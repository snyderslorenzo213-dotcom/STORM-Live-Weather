package com.storm.liveweather.ui

import android.content.Context
import android.graphics.Canvas
import android.util.AttributeSet
import android.view.View
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.viewinterop.AndroidView
import com.storm.liveweather.data.Mood
import com.storm.liveweather.data.StormLocation
import com.storm.liveweather.data.TimeMode
import com.storm.liveweather.render.SceneRenderer

/**
 * A live scene rendered on a plain View, so the animation loop never touches
 * Compose recomposition. Bakes its layers off the main thread.
 */
class SceneView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
) : View(context, attrs) {

    private val renderer = SceneRenderer()
    private val fx = SceneRenderer.Fx()
    private var scene: SceneRenderer.Built? = null
    private var generation = 0
    private var location: StormLocation? = null
    private var mood: Mood = Mood.CLEAR
    private var time: TimeMode = TimeMode.DAY
    private var battery = false
    private var animate = true
    private var startNs = System.nanoTime()
    private var lastNs = startNs

    private val tick = object : Runnable {
        override fun run() {
            invalidate()
            postDelayed(this, if (battery) 33L else 16L)
        }
    }

    fun configure(location: StormLocation, mood: Mood, time: TimeMode, battery: Boolean, animate: Boolean) {
        val changed = this.location?.id != location.id || this.mood != mood || this.time != time ||
            this.battery != battery || this.animate != animate || scene == null
        this.location = location
        this.mood = mood
        this.time = time
        this.battery = battery
        this.animate = animate
        if (!changed) return
        rebuild()
        removeCallbacks(tick)
        if (animate && isAttachedToWindow) post(tick)
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        rebuild()
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        if (animate) {
            removeCallbacks(tick)
            post(tick)
        }
    }

    override fun onDetachedFromWindow() {
        removeCallbacks(tick)
        super.onDetachedFromWindow()
    }

    private fun rebuild() {
        val loc = location ?: return
        if (width <= 0 || height <= 0) return
        val gen = ++generation
        val w = width
        val h = height
        Thread {
            val built = try {
                renderer.build(loc, mood, time, w, h, battery)
            } catch (e: Throwable) {
                null
            }
            post {
                if (gen == generation) {
                    scene?.let { recycle(it) }
                    scene = built
                    invalidate()
                } else {
                    built?.let { recycle(it) }
                }
            }
        }.start()
    }

    private fun recycle(built: SceneRenderer.Built) {
        if (!built.sky.isRecycled) built.sky.recycle()
        if (!built.land.isRecycled) built.land.recycle()
        if (!built.clouds.isRecycled) built.clouds.recycle()
    }

    override fun onDraw(canvas: Canvas) {
        val built = scene
        if (built == null) {
            canvas.drawColor(0xFF08111A.toInt())
            return
        }
        val now = System.nanoTime()
        val t = if (animate) (now - startNs) / 1_000_000_000f else 1.6f
        val dt = ((now - lastNs) / 1_000_000_000f).coerceIn(0.001f, 0.05f)
        lastNs = now
        canvas.save()
        canvas.scale(width.toFloat() / built.width, height.toFloat() / built.height)
        renderer.draw(canvas, built, t, fx, dt)
        canvas.restore()
    }
}

@Composable
fun SceneCanvas(
    location: StormLocation,
    mood: Mood,
    time: TimeMode,
    battery: Boolean,
    modifier: Modifier = Modifier,
    animate: Boolean = true,
) {
    AndroidView(
        modifier = modifier,
        factory = { context -> SceneView(context) },
        update = { view -> view.configure(location, mood, time, battery, animate) },
    )
}
