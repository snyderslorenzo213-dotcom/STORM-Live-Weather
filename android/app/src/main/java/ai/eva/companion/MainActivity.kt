package ai.eva.companion

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.net.Uri
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.text.InputType
import android.view.Gravity
import android.view.ViewGroup
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.util.Locale

/**
 * EVA Android shell. Hosts the EVA web interface and exposes a native bridge
 * for speech, intents and local inference. A browser cannot control a phone;
 * this shell can, and every sensitive action still passes the in-app approval
 * screen before it reaches [EvaBridge].
 *
 * On first launch the app asks for the address of the EVA server (the same
 * deployment the browser uses) and remembers it on the device. A build made
 * with `-PevaWebUrl=…` skips that screen.
 */
class MainActivity : AppCompatActivity() {

    private var webView: WebView? = null
    private var tts: TextToSpeech? = null
    private var recognizer: SpeechRecognizer? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        initSpeech()
        val saved = serverUrl()
        if (saved == null) showSetup(null) else loadEva(saved)
    }

    // ---------------------------------------------------------------- server

    private fun serverUrl(): String? {
        val saved = getSharedPreferences(PREFS, MODE_PRIVATE).getString(KEY_SERVER, null)?.trim()
        if (!saved.isNullOrEmpty()) return saved
        return BuildConfig.EVA_WEB_URL.trim().ifEmpty { null }
    }

    private fun label(text: String, sizeSp: Float, color: String, bold: Boolean = false): TextView =
        TextView(this).apply {
            this.text = text
            textSize = sizeSp
            setTextColor(Color.parseColor(color))
            if (bold) setTypeface(typeface, Typeface.BOLD)
            setLineSpacing(0f, 1.15f)
        }

    @SuppressLint("SetTextI18n")
    private fun showSetup(message: String?) {
        val pad = (24 * resources.displayMetrics.density).toInt()
        val column = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(pad, pad * 2, pad, pad)
            setBackgroundColor(Color.parseColor("#050508"))
        }

        column.addView(label("EVA", 34f, "#F2F4FF", bold = true))
        column.addView(label("Connect your EVA server", 18f, "#9AA0B4").apply {
            setPadding(0, pad / 2, 0, pad)
        })
        column.addView(label(
            "Enter the address where EVA runs — the same URL you open in a browser. " +
                "It is stored on this phone and never leaves the device.",
            14f,
            "#9AA0B4",
        ).apply { setPadding(0, 0, 0, pad) })

        val input = EditText(this).apply {
            hint = "https://eva.example.com"
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            setSingleLine(true)
            setTextColor(Color.parseColor("#F2F4FF"))
            setHintTextColor(Color.parseColor("#5C6378"))
            setText(serverUrl().orEmpty())
            setSelection(text.length)
        }
        column.addView(input, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))

        val error = label(message.orEmpty(), 13f, "#FF9C6B").apply { setPadding(0, pad / 2, 0, 0) }
        column.addView(error)

        val open = Button(this).apply {
            text = "Open EVA"
            setOnClickListener {
                val raw = input.text.toString().trim().trimEnd('/')
                val uri = runCatching { Uri.parse(raw) }.getOrNull()
                if (uri == null || (uri.scheme != "http" && uri.scheme != "https") || uri.host.isNullOrEmpty()) {
                    error.text = "Enter a full http:// or https:// address."
                    return@setOnClickListener
                }
                getSharedPreferences(PREFS, MODE_PRIVATE).edit().putString(KEY_SERVER, raw).apply()
                loadEva(raw)
            }
        }
        column.addView(open, LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT,
        ).apply { topMargin = pad })

        val scroll = ScrollView(this).apply {
            setBackgroundColor(Color.parseColor("#050508"))
            addView(column)
        }
        setContentView(scroll)
        input.requestFocus()
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun loadEva(url: String) {
        val view = WebView(this)
        webView = view
        setContentView(view)

        view.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        }

        val appHost = runCatching { Uri.parse(url).host }.getOrNull()
        view.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val target = request.url
                if (target.host == appHost) return false
                return try {
                    startActivity(Intent(Intent.ACTION_VIEW, target))
                    true
                } catch (e: Exception) {
                    false
                }
            }

            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (!request.isForMainFrame) return
                showSetup("Could not reach $url — ${error.description}. Check the address and your connection.")
            }
        }
        view.addJavascriptInterface(EvaBridge(this), "EvaNative")
        view.loadUrl(url)
    }

    // ---------------------------------------------------------------- speech

    private fun initSpeech() {
        tts = TextToSpeech(this) { status ->
            if (status == TextToSpeech.SUCCESS) {
                tts?.language = Locale.UK
                tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                    override fun onStart(utteranceId: String?) = dispatch("started")
                    override fun onDone(utteranceId: String?) = dispatch("end")
                    @Deprecated("Deprecated in Java")
                    override fun onError(utteranceId: String?) = dispatch("error", "Text to speech failed.")
                })
            }
        }
    }

    fun speak(text: String) {
        if (text.isBlank()) return
        tts?.speak(text, TextToSpeech.QUEUE_FLUSH, null, "eva-${System.currentTimeMillis()}")
    }

    fun stopSpeaking() {
        tts?.stop()
    }

    fun startNativeListening() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.RECORD_AUDIO), REQUEST_AUDIO)
            dispatch("error", "Microphone permission requested. Tap the microphone again once it is granted.")
            return
        }
        runOnUiThread {
            val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.getDefault().toLanguageTag())
                putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            }
            ensureRecognizer().startListening(intent)
        }
    }

    fun stopNativeListening() {
        runOnUiThread {
            recognizer?.stopListening()
            dispatch("end")
        }
    }

    private fun ensureRecognizer(): SpeechRecognizer {
        recognizer?.let { return it }
        val created = SpeechRecognizer.createSpeechRecognizer(this)
        created.setRecognitionListener(object : RecognitionListener {
            override fun onReadyForSpeech(params: Bundle?) = dispatch("started")
            override fun onBeginningOfSpeech() {}
            override fun onRmsChanged(rmsdB: Float) {}
            override fun onBufferReceived(buffer: ByteArray?) {}
            override fun onEndOfSpeech() {}
            override fun onError(error: Int) {
                dispatch("error", "Speech recognition error $error")
                dispatch("end")
            }

            override fun onResults(results: Bundle?) {
                val text = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull().orEmpty()
                dispatch("final", text)
                dispatch("end")
            }

            override fun onPartialResults(partialResults: Bundle?) {
                val text = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull().orEmpty()
                if (text.isNotEmpty()) dispatch("interim", text)
            }

            override fun onEvent(eventType: Int, params: Bundle?) {}
        })
        recognizer = created
        return created
    }

    /** Push native speech events into the web interface. */
    fun dispatch(type: String, text: String = "") {
        val detail = JSONObject().put("type", type).put("text", text).toString()
        val js = "window.dispatchEvent(new CustomEvent('eva:native-speech',{detail:$detail}))"
        runOnUiThread { webView?.evaluateJavascript(js, null) }
    }

    override fun onBackPressed() {
        val view = webView
        if (view != null && view.canGoBack()) view.goBack() else super.onBackPressed()
    }

    override fun onDestroy() {
        recognizer?.destroy()
        recognizer = null
        tts?.stop()
        tts?.shutdown()
        tts = null
        webView?.destroy()
        webView = null
        super.onDestroy()
    }

    companion object {
        private const val REQUEST_AUDIO = 41
        private const val PREFS = "eva"
        private const val KEY_SERVER = "server_url"
    }
}
