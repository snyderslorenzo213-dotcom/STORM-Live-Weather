package com.storm.liveweather

import android.app.WallpaperManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Build
import android.widget.Toast
import com.storm.liveweather.data.Mood
import com.storm.liveweather.data.StormLocation
import com.storm.liveweather.data.TimeMode
import com.storm.liveweather.render.SceneRenderer
import com.storm.liveweather.wallpaper.StormWallpaperService

/** Applies scenes as the device wallpaper, always through Android's own preview first. */
object WallpaperController {

    /** Opens the system live-wallpaper preview for STORM; the user confirms there. */
    fun openLivePreview(context: Context): Boolean {
        val component = ComponentName(context, StormWallpaperService::class.java)
        val change = Intent(WallpaperManager.ACTION_CHANGE_LIVE_WALLPAPER)
            .putExtra(WallpaperManager.EXTRA_LIVE_WALLPAPER_COMPONENT, component)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        return try {
            context.startActivity(change)
            true
        } catch (e: Exception) {
            try {
                context.startActivity(
                    Intent(WallpaperManager.ACTION_LIVE_WALLPAPER_CHOOSER)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                )
                true
            } catch (second: Exception) {
                Toast.makeText(context, "This device has no live wallpaper picker.", Toast.LENGTH_LONG).show()
                false
            }
        }
    }

    fun supportsLockScreenStill(): Boolean = Build.VERSION.SDK_INT >= Build.VERSION_CODES.N

    /**
     * True only when STORM's own live wallpaper is the one Android is currently
     * showing. A preview inside the app is never counted as applied.
     */
    fun isApplied(context: Context): Boolean = try {
        WallpaperManager.getInstance(context).wallpaperInfo?.packageName == context.packageName
    } catch (e: Exception) {
        false
    }

    /**
     * Live wallpapers cannot be assigned to the lock screen alone on most devices,
     * so STORM sets a still frame of the same scene there — same artwork, no charge.
     */
    fun setLockScreenStill(context: Context, location: StormLocation, mood: Mood, time: TimeMode): Boolean {
        if (!supportsLockScreenStill()) return false
        return try {
            val metrics = context.resources.displayMetrics
            val w = metrics.widthPixels.coerceAtLeast(320)
            val h = metrics.heightPixels.coerceAtLeast(320)
            val renderer = SceneRenderer()
            val built = renderer.build(location, mood, time, w, h, battery = false)
            val bitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(bitmap)
            renderer.draw(canvas, built, 1.6f, SceneRenderer.Fx())
            built.sky.recycle()
            built.land.recycle()
            built.clouds.recycle()
            WallpaperManager.getInstance(context)
                .setBitmap(bitmap, null, true, WallpaperManager.FLAG_LOCK)
            true
        } catch (e: Exception) {
            false
        }
    }
}
