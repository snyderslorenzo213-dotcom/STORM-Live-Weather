package com.storm.liveweather.wallpaper

import android.content.SharedPreferences
import android.graphics.Canvas
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.service.wallpaper.WallpaperService
import android.view.SurfaceHolder
import com.storm.liveweather.data.Mood
import com.storm.liveweather.data.SceneCatalog
import com.storm.liveweather.data.SceneState
import com.storm.liveweather.data.StormLocation
import com.storm.liveweather.data.StormPrefs
import com.storm.liveweather.data.TimeMode
import com.storm.liveweather.data.WeatherNow
import com.storm.liveweather.render.SceneRenderer
import com.storm.liveweather.weather.WeatherRepository
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

/**
 * The real Android live wallpaper: a Canvas-rendered South African scene that
 * follows the user's saved location and, in auto mode, the actual forecast.
 * Frames are paced at 60 fps (30 fps in battery saving) and stop entirely when
 * the wallpaper is not visible.
 */
class StormWallpaperService : WallpaperService() {

    override fun onCreateEngine(): Engine = StormEngine()

    inner class StormEngine : Engine() {

        private val handler = Handler(Looper.getMainLooper())
        private val renderer = SceneRenderer()
        private val fx = SceneRenderer.Fx()
        private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

        private val prefs: StormPrefs by lazy { StormPrefs.of(this@StormWallpaperService) }

        private var built: SceneRenderer.Built? = null
        private var generation = 0
        private var location: StormLocation? = null
        private var mood: Mood = Mood.CLEAR
        private var time: TimeMode = TimeMode.DAY
        private var battery = false
        private var visible = false
        private var width = 0
        private var height = 0
        private var startNs = 0L
        private var lastNs = 0L
        private var lastWeatherAttempt = 0L

        private val prefListener =
            SharedPreferences.OnSharedPreferenceChangeListener { _, _ -> applySettings(force = true) }

        private val frame = object : Runnable {
            override fun run() {
                drawFrame()
                handler.postDelayed(this, if (battery) FRAME_MS_BATTERY else FRAME_MS)
            }
        }

        override fun onCreate(surfaceHolder: SurfaceHolder) {
            super.onCreate(surfaceHolder)
            startNs = System.nanoTime()
            lastNs = startNs
            prefs.registerListener(prefListener)
            setOffsetNotificationsEnabled(false)
            maybeRefreshWeather()
        }

        override fun onDestroy() {
            super.onDestroy()
            handler.removeCallbacks(frame)
            prefs.unregisterListener(prefListener)
            scope.cancel()
            releaseScene()
        }

        override fun onVisibilityChanged(visible: Boolean) {
            this.visible = visible
            handler.removeCallbacks(frame)
            if (visible) {
                startNs = System.nanoTime()
                lastNs = startNs
                applySettings(force = built == null)
                drawFrame()
                handler.postDelayed(frame, if (battery) FRAME_MS_BATTERY else FRAME_MS)
                maybeRefreshWeather()
            }
        }

        override fun onSurfaceChanged(holder: SurfaceHolder, format: Int, w: Int, h: Int) {
            super.onSurfaceChanged(holder, format, w, h)
            width = w
            height = h
            applySettings(force = true)
        }

        override fun onSurfaceDestroyed(holder: SurfaceHolder) {
            super.onSurfaceDestroyed(holder)
            visible = false
            handler.removeCallbacks(frame)
        }

        /** Reads the saved wallpaper settings and rebuilds the baked layers when they change. */
        private fun applySettings(force: Boolean) {
            val loc = SceneCatalog.byId(this@StormWallpaperService, prefs.locationId)
            val cached = WeatherRepository.cachedOrStale(this@StormWallpaperService, loc)
            val newMood = SceneState.mood(prefs.mode, prefs.mood, cached)
            val newTime = SceneState.time(prefs.mode, prefs.timeMode, cached)
            val newBattery = prefs.batterySaver

            val changed = force || location?.id != loc.id || mood != newMood || time != newTime || battery != newBattery
            location = loc
            mood = newMood
            time = newTime
            battery = newBattery
            if (changed) rebuild(loc, newMood, newTime, newBattery)
        }

        private fun rebuild(loc: StormLocation, m: Mood, tm: TimeMode, saver: Boolean) {
            if (width <= 0 || height <= 0) return
            val gen = ++generation
            val w = width
            val h = height
            Thread {
                val next = try {
                    renderer.build(loc, m, tm, w, h, saver)
                } catch (e: OutOfMemoryError) {
                    // Extremely large displays: fall back to half-resolution baking.
                    try {
                        renderer.build(loc, m, tm, w / 2, h / 2, true)
                    } catch (ignored: Throwable) {
                        null
                    }
                } catch (e: Throwable) {
                    null
                }
                handler.post {
                    if (gen != generation) {
                        next?.let { recycle(it) }
                        return@post
                    }
                    built?.let { recycle(it) }
                    built = next
                    fx.seed(java.util.Random(System.nanoTime()))
                    drawFrame()
                }
            }.start()
        }

        private fun drawFrame() {
            val scene = built ?: return
            val holder = surfaceHolder
            val now = System.nanoTime()
            val t = (now - startNs) / 1_000_000_000f
            val dt = ((now - lastNs) / 1_000_000_000f).coerceIn(0.001f, 0.05f)
            lastNs = now

            var canvas: Canvas? = null
            try {
                canvas = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    try {
                        holder.lockHardwareCanvas()
                    } catch (e: Throwable) {
                        holder.lockCanvas()
                    }
                } else {
                    holder.lockCanvas()
                }
                if (canvas != null) {
                    canvas.scale(width.toFloat() / scene.width, height.toFloat() / scene.height)
                    renderer.draw(canvas, scene, t, fx, dt)
                }
            } catch (e: Throwable) {
                // A surface can vanish mid-frame while the wallpaper is being swapped.
            } finally {
                if (canvas != null) {
                    try {
                        holder.unlockCanvasAndPost(canvas)
                    } catch (ignored: Throwable) {
                    }
                }
            }
        }

        /**
         * Refreshes live conditions at most every 30 minutes while visible, so the
         * wallpaper stays truthful without waking the network in the background.
         */
        private fun maybeRefreshWeather() {
            if (prefs.mode != StormPrefs.MODE_AUTO) return
            val now = System.currentTimeMillis()
            if (now - lastWeatherAttempt < WEATHER_REFRESH_MS) return
            lastWeatherAttempt = now
            val loc = location ?: return
            scope.launch {
                val fresh: WeatherNow? = WeatherRepository.refresh(this@StormWallpaperService, loc)
                if (fresh != null) handler.post { applySettings(force = true) }
            }
        }

        private fun releaseScene() {
            built?.let { recycle(it) }
            built = null
        }

        private fun recycle(scene: SceneRenderer.Built) {
            if (!scene.sky.isRecycled) scene.sky.recycle()
            if (!scene.land.isRecycled) scene.land.recycle()
            if (!scene.clouds.isRecycled) scene.clouds.recycle()
        }
    }

    companion object {
        private const val FRAME_MS = 16L
        private const val FRAME_MS_BATTERY = 33L
        private const val WEATHER_REFRESH_MS = 30L * 60L * 1000L
    }
}
