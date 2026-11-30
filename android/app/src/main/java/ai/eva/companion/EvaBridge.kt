package ai.eva.companion

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.AlarmClock
import android.provider.CalendarContract
import android.provider.Settings
import android.telephony.SmsManager
import android.webkit.JavascriptInterface
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.net.URLEncoder
import java.time.Instant

/**
 * JavaScript bridge exposed to the EVA web interface as `window.EvaNative`.
 *
 * Only actions the user approved in the EVA approval screen are dispatched here
 * by the web app. Every method returns JSON so failures are reported honestly.
 */
class EvaBridge(private val activity: MainActivity) {

    @JavascriptInterface
    fun getPlatform(): String = "android"

    @JavascriptInterface
    fun getVersion(): String = BuildConfig.VERSION_NAME

    @JavascriptInterface
    fun getCapabilities(): String = JSONObject()
        .put("platform", "android")
        .put("voice", true)
        .put("intents", true)
        .put("localInference", LocalInference.isAvailable())
        .put("engine", "llama.cpp (interface)")
        .toString()

    @JavascriptInterface
    fun speak(text: String) = activity.speak(text)

    @JavascriptInterface
    fun stopSpeaking() = activity.stopSpeaking()

    @JavascriptInterface
    fun startListening() = activity.startNativeListening()

    @JavascriptInterface
    fun stopListening() = activity.stopNativeListening()

    @JavascriptInterface
    fun execute(kind: String, payloadJson: String): String {
        return try {
            val payload = if (payloadJson.isBlank()) JSONObject() else JSONObject(payloadJson)
            val result = when (kind) {
                "open_app" -> openApp(payload.optString("packageName"))
                "open_settings" -> openSettings(payload.optString("screen"))
                "whatsapp_message" -> whatsapp(payload)
                "call_contact" -> dial(payload.optString("phone"))
                "send_sms" -> sms(payload)
                "create_reminder", "calendar_event" -> calendar(payload, kind)
                "notification" -> notify(payload)
                else -> fail("Unsupported action: $kind")
            }
            result.toString()
        } catch (e: Exception) {
            fail(e.message ?: "Action failed").toString()
        }
    }

    private fun ok(message: String) = JSONObject().put("ok", true).put("message", message)

    private fun fail(message: String) = JSONObject().put("ok", false).put("error", message)

    private fun launch(intent: Intent, message: String): JSONObject {
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        activity.startActivity(intent)
        return ok(message)
    }

    private fun openApp(pkg: String): JSONObject {
        if (pkg.isBlank()) return fail("No package name provided.")
        val intent = activity.packageManager.getLaunchIntentForPackage(pkg)
            ?: return fail("That app is not installed: $pkg")
        return launch(intent, "Opened $pkg")
    }

    private fun openSettings(screen: String): JSONObject {
        val action = when (screen.lowercase()) {
            "wifi" -> Settings.ACTION_WIFI_SETTINGS
            "bluetooth" -> Settings.ACTION_BLUETOOTH_SETTINGS
            "battery" -> Settings.ACTION_BATTERY_SAVER_SETTINGS
            "apps" -> Settings.ACTION_APPLICATION_SETTINGS
            "notifications" -> Settings.ACTION_APP_NOTIFICATION_SETTINGS
            else -> Settings.ACTION_SETTINGS
        }
        val intent = Intent(action)
        if (action == Settings.ACTION_APP_NOTIFICATION_SETTINGS) {
            intent.putExtra(Settings.EXTRA_APP_PACKAGE, activity.packageName)
        }
        return launch(intent, "Opened settings: ${screen.ifBlank { "main" }}")
    }

    private fun whatsapp(payload: JSONObject): JSONObject {
        val phone = payload.optString("phone").filter { it.isDigit() }
        val message = payload.optString("message")
        if (phone.isBlank()) return fail("A phone number is required.")
        val url = "https://wa.me/$phone?text=${URLEncoder.encode(message, "UTF-8")}"
        return launch(
            Intent(Intent.ACTION_VIEW, Uri.parse(url)),
            "Opened WhatsApp with your message. Press send to deliver it."
        )
    }

    private fun dial(phone: String): JSONObject {
        if (phone.isBlank()) return fail("A phone number is required.")
        return launch(Intent(Intent.ACTION_DIAL, Uri.parse("tel:${Uri.encode(phone)}")), "Dialler opened for $phone")
    }

    private fun sms(payload: JSONObject): JSONObject {
        val phone = payload.optString("phone")
        val message = payload.optString("message")
        if (phone.isBlank() || message.isBlank()) return fail("Phone number and message are required.")
        val granted = ContextCompat.checkSelfPermission(activity, Manifest.permission.SEND_SMS) == PackageManager.PERMISSION_GRANTED
        if (!granted) {
            return launch(
                Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:$phone")).putExtra("sms_body", message),
                "SMS permission is not granted, so EVA opened your messaging app with the message ready."
            )
        }
        @Suppress("DEPRECATION")
        SmsManager.getDefault().sendTextMessage(phone, null, message, null, null)
        return ok("SMS sent to $phone")
    }

    private fun calendar(payload: JSONObject, kind: String): JSONObject {
        val title = payload.optString("title").ifBlank { "EVA reminder" }
        if (kind == "create_reminder" && payload.optString("when").isBlank()) {
            val alarm = Intent(AlarmClock.ACTION_SET_ALARM)
                .putExtra(AlarmClock.EXTRA_MESSAGE, title)
                .putExtra(AlarmClock.EXTRA_SKIP_UI, false)
            return launch(alarm, "Alarm screen opened for $title")
        }
        val begin = parseTime(payload.optString("when").ifBlank { payload.optString("start") })
        val end = parseTime(payload.optString("end").ifBlank { payload.optString("when") }).let {
            if (it <= begin) begin + 3_600_000 else it
        }
        val intent = Intent(Intent.ACTION_INSERT).apply {
            data = CalendarContract.Events.CONTENT_URI
            putExtra(CalendarContract.Events.TITLE, title)
            putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, begin)
            putExtra(CalendarContract.EXTRA_EVENT_END_TIME, end)
        }
        return launch(intent, "Calendar entry ready for $title")
    }

    private fun parseTime(value: String): Long = runCatching { Instant.parse(value).toEpochMilli() }
        .getOrElse { System.currentTimeMillis() + 3_600_000 }

    private fun notify(payload: JSONObject): JSONObject {
        val title = payload.optString("title").ifBlank { "EVA" }
        val body = payload.optString("body")
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(activity, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            return fail("Notification permission is not granted.")
        }
        val manager = activity.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= 26) {
            manager.createNotificationChannel(NotificationChannel("eva", "EVA", NotificationManager.IMPORTANCE_DEFAULT))
        }
        val notification = NotificationCompat.Builder(activity, "eva")
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(title)
            .setContentText(body)
            .setAutoCancel(true)
            .build()
        manager.notify(System.currentTimeMillis().toInt(), notification)
        return ok("Notification posted.")
    }
}
