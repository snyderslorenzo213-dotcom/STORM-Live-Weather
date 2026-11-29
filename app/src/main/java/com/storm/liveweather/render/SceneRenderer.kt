package com.storm.liveweather.render

import android.graphics.Bitmap
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import com.storm.liveweather.data.Mood
import com.storm.liveweather.data.Palette
import com.storm.liveweather.data.SceneDef
import com.storm.liveweather.data.StormLocation
import com.storm.liveweather.data.TimeMode
import java.util.Random
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin

/**
 * Renders a South African scene at native resolution — the same geometry that
 * paints a 320px thumbnail paints a 4K UHD frame, with no upscaling anywhere.
 *
 * Static layers (sky, terrain, clouds) are baked once per scene/size; animation
 * costs a handful of draws per frame, which is what keeps the wallpaper light on
 * the battery. Mirrors preview-web/scene.js.
 */
class SceneRenderer {

    class Geo(
        val w: Float,
        val h: Float,
        val horizon: Float,
        val ground: Float,
        val sunX: Float,
        val sunY: Float,
        val water: Boolean,
    )

    class Palm(val x: Float, val height: Float, val lean: Float, val phase: Float, val fronds: Int)
    class Tree(val x: Float, val height: Float, val lean: Float, val phase: Float)
    class Oak(val x: Float, val r: Float, val phase: Float)

    class Foreground(
        val kind: String,
        val palms: List<Palm>,
        val trees: List<Tree>,
        val oaks: List<Oak>,
        val blades: FloatArray, // x, height, bend, phase, width
        val groundY: Float,
        val color: Int,
        val colorLight: Int,
    )

    class Built(
        val width: Int,
        val height: Int,
        val sky: Bitmap,
        val land: Bitmap,
        val clouds: Bitmap,
        val geo: Geo,
        val palette: Palette,
        val fg: Foreground,
        val drops: FloatArray, // x, y, len, speed, alpha
        val spray: FloatArray, // x, y, r, speed
        val cloudSpeed: Float,
        val waterTop: Float,
        val waterBottom: Float,
        val waterActive: Boolean,
        val sunColX: Float,
        val sunStrength: Float,
        val mood: Mood,
        val night: Boolean,
        val battery: Boolean,
        val vignette: Shader?,
        val sunColumnShader: Shader?,
        val grain: Shader?,
        val lightningSeed: Long,
    )

    /** Mutable per-view animation state (lightning schedule). */
    class Fx {
        var next: Float = 2f
        var flash: Float = 0f
        var bolt: FloatArray? = null

        fun seed(rnd: Random) {
            next = 2f + rnd.nextFloat() * 6f
            flash = 0f
            bolt = null
        }
    }

    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
    private val bitmapPaint = Paint(Paint.FILTER_BITMAP_FLAG)
    private val path = Path()

    /** Horizon colour of the current scene; distant ridges fade toward it for aerial depth. */
    private var ridgeHaze: Int = 0xFF9FB6CC.toInt()

    // ------------------------------------------------------------------ build

    fun build(
        location: StormLocation,
        mood: Mood,
        time: TimeMode,
        width: Int,
        height: Int,
        battery: Boolean,
        seedSalt: String = "",
    ): Built {
        val w = max(32, width).toFloat()
        val h = max(32, height).toFloat()
        val night = time == TimeMode.NIGHT
        val dusk = time == TimeMode.DUSK
        val pal = location.palette
        val sc = location.scene
        val rnd = Random(seedOf(location.id + mood.id + time.name + seedSalt))
        val skyStops = pal.sky(night, dusk)
        val water = sc.water in WATER_KINDS
        val horizon = h * (if (water) 0.585f else 0.645f)
        val ground = h * 0.735f
        val sunX = if (night) 0.74f else if (dusk) 0.26f else 0.7f
        val sunY = if (night) 0.14f else if (dusk) horizon / h - 0.035f else 0.15f
        val geo = Geo(w, h, horizon, ground, sunX, sunY, water)

        val sky = buildSky(w, h, horizon, skyStops, pal, mood, night, dusk, sunX, sunY, rnd, battery)
        val landResult = buildLand(w, h, horizon, ground, water, sc, pal, skyStops, mood, night, dusk, rnd, battery)
        val clouds = buildClouds(w, h, skyStops, mood, night, rnd, battery)

        val fg = buildForeground(sc, pal, rnd, w, h, night, battery)

        val dropCount = (if (battery) 90 else 200) * mood.rain
        val drops = FloatArray(dropCount.toInt() * 5)
        var di = 0
        for (i in 0 until dropCount.toInt()) {
            drops[di++] = rnd.nextFloat()
            drops[di++] = rnd.nextFloat()
            drops[di++] = 0.02f + rnd.nextFloat() * 0.05f
            drops[di++] = 0.7f + rnd.nextFloat() * 0.8f
            drops[di++] = 0.12f + rnd.nextFloat() * 0.28f
        }

        val sprayList = ArrayList<Float>()
        if (mood.wind > 0.7f && water) {
            val n = if (battery) 20 else 55
            for (i in 0 until n) {
                sprayList += rnd.nextFloat()
                sprayList += 0.62f + rnd.nextFloat() * 0.2f
                sprayList += 1f + rnd.nextFloat() * 2.5f
                sprayList += 0.2f + rnd.nextFloat() * 0.6f
            }
        }

        val vignette = RadialGradient(
            w * 0.5f, h * 0.5f, max(w, h) * 0.78f,
            intArrayOf(0x00000000, 0x00000000, 0x42000000),
            floatArrayOf(0f, 0.3f, 1f),
            Shader.TileMode.CLAMP,
        )

        val sunStrength = mood.sun * (if (night) 0.85f else 1f)
        val waterTop: Float = landResult.waterTop
        val waterBottom: Float = landResult.waterBottom
        val sunColumnShader: Shader? = if (water && sunStrength > 0.05f) {
            val tint = if (night) pal.moon else pal.sun
            LinearGradient(
                0f, waterTop, 0f, waterBottom,
                intArrayOf(alpha(tint, 0.3f * sunStrength), alpha(tint, 0f)),
                floatArrayOf(0f, 1f),
                Shader.TileMode.CLAMP,
            )
        } else null

        val grain = BitmapShader(buildGrain(rnd), Shader.TileMode.REPEAT, Shader.TileMode.REPEAT)

        return Built(
            width = w.toInt(),
            height = h.toInt(),
            sky = sky,
            land = landResult.bitmap,
            clouds = clouds,
            geo = geo,
            palette = pal,
            fg = fg,
            drops = drops,
            spray = sprayList.toFloatArray(),
            cloudSpeed = 0.004f + mood.wind * 0.012f,
            waterTop = waterTop,
            waterBottom = waterBottom,
            waterActive = water,
            sunColX = sunX,
            sunStrength = sunStrength,
            mood = mood,
            night = night,
            battery = battery,
            vignette = vignette,
            sunColumnShader = sunColumnShader,
            grain = grain,
            lightningSeed = rnd.nextLong(),
        )
    }

    private fun buildSky(
        w: Float,
        h: Float,
        horizon: Float,
        skyStops: IntArray,
        pal: Palette,
        mood: Mood,
        night: Boolean,
        dusk: Boolean,
        sunX: Float,
        sunY: Float,
        rnd: Random,
        battery: Boolean,
    ): Bitmap {
        val bmp = Bitmap.createBitmap(w.toInt(), h.toInt(), Bitmap.Config.ARGB_8888)
        val c = Canvas(bmp)
        val p = Paint(Paint.ANTI_ALIAS_FLAG)

        p.shader = LinearGradient(
            0f, 0f, 0f, horizon * 1.02f,
            intArrayOf(skyStops[0], skyStops[1], skyStops[2]),
            floatArrayOf(0f, 0.55f, 1f),
            Shader.TileMode.CLAMP,
        )
        c.drawRect(0f, 0f, w, h, p)

        val hazeTint = if (dusk) mix(skyStops[2], pal.accent, 0.4f) else mix(skyStops[2], 0xFFFFFFFF.toInt(), 0.34f)
        p.shader = LinearGradient(
            0f, horizon - h * 0.3f, 0f, horizon + h * 0.02f,
            intArrayOf(
                alpha(skyStops[2], 0f),
                alpha(hazeTint, if (dusk) 0.75f else 0.5f),
            ),
            floatArrayOf(0f, 1f),
            Shader.TileMode.CLAMP,
        )
        c.drawRect(0f, horizon - h * 0.3f, w, horizon + h * 0.02f, p)
        p.shader = null

        if (night) {
            p.shader = LinearGradient(
                w * 0.1f, h * 0.05f, w * 0.9f, horizon,
                intArrayOf(alpha(0xFFCDD8FF.toInt(), 0f), alpha(0xFFCDD8FF.toInt(), 0.1f), alpha(0xFFCDD8FF.toInt(), 0f)),
                floatArrayOf(0f, 0.5f, 1f),
                Shader.TileMode.CLAMP,
            )
            c.drawRect(0f, 0f, w, horizon, p)
            p.shader = null
            val stars = if (battery) 90 else 190
            for (i in 0 until stars) {
                val x = rnd.nextFloat() * w
                val y = rnd.nextFloat() * horizon * 0.92f
                val r = 0.4f + rnd.nextFloat() * 1.5f
                val a = 0.25f + rnd.nextFloat() * 0.7f * (1f - y / horizon)
                p.color = alpha(0xFFF0F6FF.toInt(), a)
                c.drawCircle(x, y, r, p)
            }
        }

        val cx = sunX * w
        val cy = sunY * h
        val bodyR = min(w, h) * (if (night) 0.045f else 0.055f)
        val glowR = min(w, h) * 0.42f
        val strength = mood.sun * (if (night) 0.85f else 1f)
        if (strength > 0.03f) {
            val body = if (night) pal.moon else pal.sun
            p.shader = RadialGradient(
                cx, cy, max(1f, glowR),
                intArrayOf(
                    alpha(body, (if (night) 0.5f else 0.42f) * strength),
                    alpha(pal.accent, (if (dusk || night) 0.22f else 0.1f) * strength),
                    alpha(pal.accent, 0f),
                ),
                floatArrayOf(0f, 0.25f, 1f),
                Shader.TileMode.CLAMP,
            )
            c.drawRect(0f, 0f, w, h, p)
            p.shader = null
            p.color = alpha(body, 0.35f + 0.65f * strength)
            c.drawCircle(cx, cy, bodyR, p)
            if (night) {
                p.color = alpha(0xFFA8B4CF.toInt(), 0.35f)
                for (i in 0 until 5) {
                    c.drawCircle(
                        cx + (rnd.nextFloat() - 0.5f) * bodyR,
                        cy + (rnd.nextFloat() - 0.5f) * bodyR,
                        bodyR * (0.1f + rnd.nextFloat() * 0.2f),
                        p,
                    )
                }
            }
        }

        if (mood.dark > 0f) {
            p.color = alpha(0xFF0A101A.toInt(), mood.dark * (if (night) 0.35f else 1f))
            c.drawRect(0f, 0f, w, h, p)
        }
        return bmp
    }

    private class LandResult(val bitmap: Bitmap, val waterTop: Float, val waterBottom: Float)

    private fun buildLand(
        w: Float,
        h: Float,
        horizon: Float,
        ground: Float,
        water: Boolean,
        sc: SceneDef,
        pal: Palette,
        skyStops: IntArray,
        mood: Mood,
        night: Boolean,
        dusk: Boolean,
        rnd: Random,
        battery: Boolean,
    ): LandResult {
        val bmp = Bitmap.createBitmap(w.toInt(), h.toInt(), Bitmap.Config.ARGB_8888)
        val c = Canvas(bmp)
        val p = Paint(Paint.ANTI_ALIAS_FLAG)

        ridgeHaze = skyStops[2]
        val ridgeBase = horizon + 2f
        val farFill = mix(pal.far[0], skyStops[2], if (mood.dark > 0.2f) 0.3f else 0.16f)
        val farFill2 = mix(pal.far[min(1, pal.far.size - 1)], skyStops[2], 0.2f)

        when (sc.terrain) {
            "mountains" -> {
                mountainRange(c, rnd, w, ridgeBase, h * 0.2f, horizon + h * 0.16f, farFill, 3)
                mountainRange(c, rnd, w, ridgeBase + h * 0.02f, h * 0.13f, horizon + h * 0.2f, farFill2, 4)
            }
            "table" -> {
                val table = Path()
                for (i in 0..120) {
                    val x = i / 120f
                    val y = if (x > 0.2f && x < 0.8f) {
                        ridgeBase - h * 0.19f * (1f - 0.12f * exp(-((x - 0.5f) / 0.05f).pow(2)))
                    } else {
                        val top = 0.2f + 0.62f * sin(coerce((x - 0.16f) / 0.68f, 0f, 1f) * PI.toFloat()).pow(0.22f)
                        ridgeBase - h * 0.19f * top * 0.6f
                    }
                    if (i == 0) table.moveTo(x * w, y) else table.lineTo(x * w, y)
                }
                fillRidge(c, table, w, horizon + h * 0.2f, farFill)
                val lions = Path()
                for (i in 0..60) {
                    val x = i / 60f
                    val lx = (0.8f + x * 0.22f) * w
                    val ly = ridgeBase - h * 0.1f * sin(x * PI.toFloat()) * 0.9f
                    if (i == 0) lions.moveTo(lx, ly) else lions.lineTo(lx, ly)
                }
                fillRidge(c, lions, w, horizon + h * 0.2f, mix(pal.far[1], skyStops[2], 0.1f))
            }
            "heads" -> {
                val left = Path()
                for (i in 0..40) {
                    val x = i / 40f
                    val lx = x * 0.34f * w
                    val ly = ridgeBase - h * 0.13f * sin(x * PI.toFloat() * 0.92f)
                    if (i == 0) left.moveTo(lx, ly) else left.lineTo(lx, ly)
                }
                fillRidge(c, left, w, horizon + h * 0.12f, farFill)
                val right = Path()
                for (i in 0..40) {
                    val x = i / 40f
                    val rx = (0.68f + x * 0.32f) * w
                    val ry = ridgeBase - h * 0.11f * sin(x * PI.toFloat() * 0.92f)
                    if (i == 0) right.moveTo(rx, ry) else right.lineTo(rx, ry)
                }
                fillRidge(c, right, w, horizon + h * 0.12f, farFill)
            }
            "koppies" -> {
                fillRidge(c, ridgePath(rnd, w, ridgeBase, h * 0.075f, 40, false), w, horizon + h * 0.1f, farFill)
                fillRidge(c, ridgePath(rnd, w, ridgeBase + h * 0.01f, h * 0.05f, 34, false), w, horizon + h * 0.1f, farFill2)
            }
            "dunes" -> fillRidge(c, ridgePath(rnd, w, ridgeBase, h * 0.045f, 30, false), w, horizon + h * 0.08f, farFill)
            "cliffs" -> fillRidge(c, ridgePath(rnd, w, ridgeBase, h * 0.06f, 30, false), w, horizon + h * 0.1f, farFill)
            "low" -> fillRidge(c, ridgePath(rnd, w, ridgeBase, h * 0.022f, 26, false), w, horizon + h * 0.06f, farFill)
            else -> fillRidge(c, ridgePath(rnd, w, ridgeBase, h * 0.06f, 34, false), w, horizon + h * 0.1f, farFill)
        }

        var waterTop = 0f
        var waterBottom = 0f
        if (water) {
            waterTop = horizon
            waterBottom = h
            p.shader = LinearGradient(
                0f, waterTop, 0f, h,
                intArrayOf(mix(pal.water[0], skyStops[2], 0.42f), pal.water[0], pal.water[1]),
                floatArrayOf(0f, 0.35f, 1f),
                Shader.TileMode.CLAMP,
            )
            c.drawRect(0f, waterTop, w, h, p)
            p.shader = null
            p.color = alpha(mix(skyStops[2], pal.sun, 0.35f), 0.55f)
            c.drawRect(0f, waterTop - max(1f, h * 0.0015f), w, waterTop + max(1.5f, h * 0.003f), p)
            for (i in 0 until 14) {
                val y = waterTop + (waterBottom - waterTop) * (i / 14f).pow(1.6f)
                p.color = alpha(mix(pal.water[0], 0xFFFFFFFF.toInt(), 0.5f), 0.05f + 0.05f * rnd.nextFloat())
                c.drawRect(0f, y, w, y + max(1f, (waterBottom - waterTop) * 0.004f * (1f + i * 0.3f)), p)
            }
        }

        if (!water || sc.water == "river" || sc.water == "canals") {
            val midBase = if (water) waterTop + h * 0.06f else ground
            fillRidge(c, ridgePath(rnd, w, midBase, h * 0.045f, 30, false), w, h, mix(pal.mid[0], skyStops[2], 0.12f))
            if (sc.water == "river") {
                val river = Path()
                river.moveTo(0f, waterTop + h * 0.05f)
                for (i in 0..40) {
                    val x = i / 40f
                    river.lineTo(x * w, waterTop + h * (0.05f + 0.03f * sin(x * 6f + 1.2f)))
                }
                for (i in 40 downTo 0) {
                    val x = i / 40f
                    river.lineTo(x * w, waterTop + h * (0.13f + 0.02f * sin(x * 5f + 2.4f)))
                }
                river.close()
                p.shader = LinearGradient(
                    0f, waterTop, 0f, waterTop + h * 0.1f,
                    intArrayOf(mix(pal.water[0], skyStops[2], 0.45f), pal.water[1]),
                    floatArrayOf(0f, 1f),
                    Shader.TileMode.CLAMP,
                )
                c.drawPath(river, p)
                p.shader = null
                waterTop += h * 0.02f
                waterBottom = waterTop + h * 0.11f
            }
        }

        if (!water || sc.terrain == "dunes" || sc.terrain == "cliffs") {
            val nearBase = if (water) h * 0.94f else ground + h * 0.02f
            fillRidge(c, ridgePath(rnd, w, nearBase, h * 0.03f, 26, false), w, h, mix(pal.near[0], pal.mid[0], 0.3f))
        }

        drawStructures(c, w, h, horizon, ground, water, sc, pal, rnd, night, battery)
        return LandResult(bmp, waterTop, waterBottom)
    }

    private fun buildClouds(
        w: Float,
        h: Float,
        skyStops: IntArray,
        mood: Mood,
        night: Boolean,
        rnd: Random,
        battery: Boolean,
    ): Bitmap {
        // Baked at full resolution (2x width for a seamless drift loop): no upscaling.
        // Only the top of the sky carries cloud, so the layer is 55% tall — same pixels
        // where it matters, without a full-height bitmap eating the wallpaper's memory.
        val cw = (w * 2f).toInt().coerceAtLeast(2)
        val ch = (h * 0.55f).toInt().coerceAtLeast(2)
        val bmp = Bitmap.createBitmap(cw, ch, Bitmap.Config.ARGB_8888)
        val c = Canvas(bmp)
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        if (mood.cover > 0.05f) {
            val count = ((if (battery) 6 else 11) * (0.4f + mood.cover)).toInt()
            // Sunlit crowns over shaded bases: what makes a cloud read as volume, not a blob.
            val lit = if (night) mix(0xFF46536E.toInt(), skyStops[2], 0.3f)
            else mix(skyStops[2], 0xFFFFFFFF.toInt(), 0.78f - mood.dark * 0.5f)
            val shaded = if (night) 0xFF151C2A.toInt()
            else mix(skyStops[1], 0xFF202A38.toInt(), 0.35f + mood.dark * 0.45f)
            val a = 0.1f + mood.cover * 0.32f
            for (i in 0 until count) {
                val bandY = h * (0.04f + rnd.nextFloat() * (if (night) 0.3f else 0.42f))
                val cx = rnd.nextFloat() * cw
                val s = (0.5f + rnd.nextFloat() * 1.1f) * (w / 1400f)
                val puffs = 7 + rnd.nextInt(7)
                for (k in 0 until puffs) {
                    val px = cx + (k - puffs / 2f) * 90f * s * (0.7f + rnd.nextFloat() * 0.5f)
                    val py = bandY + (rnd.nextFloat() - 0.5f) * 46f * s
                    val pr = (60f + rnd.nextFloat() * 90f) * s
                    p.shader = RadialGradient(
                        px, py + pr * 0.2f, max(1f, pr),
                        intArrayOf(alpha(shaded, a * 0.6f), alpha(shaded, a * 0.3f), alpha(shaded, 0f)),
                        floatArrayOf(0f, 0.6f, 1f),
                        Shader.TileMode.CLAMP,
                    )
                    c.drawRect(px - pr, py - pr, px + pr, py + pr * 2f, p)
                    val lr = pr * 0.85f
                    p.shader = RadialGradient(
                        px, py - pr * 0.22f, max(1f, lr),
                        intArrayOf(alpha(lit, a * 0.85f), alpha(lit, a * 0.4f), alpha(lit, 0f)),
                        floatArrayOf(0f, 0.6f, 1f),
                        Shader.TileMode.CLAMP,
                    )
                    c.drawRect(px - lr, py - lr - pr * 0.22f, px + lr, py + lr, p)
                }
            }
            p.shader = null
            if (mood.dark > 0.25f) {
                p.shader = LinearGradient(
                    0f, 0f, 0f, h * 0.3f,
                    intArrayOf(alpha(0xFF161D2A.toInt(), 0.35f * mood.dark), alpha(0xFF161D2A.toInt(), 0f)),
                    floatArrayOf(0f, 1f),
                    Shader.TileMode.CLAMP,
                )
                c.drawRect(0f, 0f, cw.toFloat(), h * 0.3f, p)
                p.shader = null
            }
        }
        return bmp
    }

    private fun buildForeground(
        sc: SceneDef,
        pal: Palette,
        rnd: Random,
        w: Float,
        h: Float,
        night: Boolean,
        battery: Boolean,
    ): Foreground {
        val kind = sc.foreground
        val palms = ArrayList<Palm>()
        val trees = ArrayList<Tree>()
        val oaks = ArrayList<Oak>()
        var blades = FloatArray(0)
        when (kind) {
            "palms" -> {
                val n = if (w > h) 3 else 2
                for (i in 0 until n) {
                    palms += Palm(
                        0.12f + rnd.nextFloat() * 0.76f,
                        0.3f + rnd.nextFloat() * 0.16f,
                        (rnd.nextFloat() - 0.5f) * 0.5f,
                        rnd.nextFloat() * 6.28f,
                        7 + rnd.nextInt(3),
                    )
                }
            }
            "acacia" -> {
                trees += Tree(0.16f + rnd.nextFloat() * 0.2f, 0.26f + rnd.nextFloat() * 0.08f, 0.1f, rnd.nextFloat() * 6.28f)
                if (w > h * 1.2f) {
                    trees += Tree(0.72f + rnd.nextFloat() * 0.2f, 0.18f + rnd.nextFloat() * 0.06f, -0.08f, rnd.nextFloat() * 6.28f)
                }
            }
            "oaks" -> for (i in 0 until 3) {
                oaks += Oak(0.1f + i * 0.32f + rnd.nextFloat() * 0.1f, 0.06f + rnd.nextFloat() * 0.05f, rnd.nextFloat() * 6.28f)
            }
            "reeds", "grass", "fynbos" -> {
                val n = if (battery) 60 else 140
                blades = FloatArray(n * 5)
                val tall = kind == "reeds"
                var i = 0
                for (k in 0 until n) {
                    blades[i++] = rnd.nextFloat()
                    blades[i++] = (if (tall) 0.06f else 0.028f) + rnd.nextFloat() * (if (tall) 0.08f else 0.05f)
                    blades[i++] = (rnd.nextFloat() - 0.5f) * 0.4f
                    blades[i++] = rnd.nextFloat() * 6.28f
                    blades[i++] = 0.6f + rnd.nextFloat() * 1.4f
                }
            }
        }
        val color = if (night) mix(pal.near[1], 0xFF000000.toInt(), 0.25f) else pal.near[0]
        val colorLight = if (night) mix(pal.near[0], 0xFF000000.toInt(), 0.1f) else mix(pal.near[0], pal.mid[1], 0.4f)
        return Foreground(kind, palms, trees, oaks, blades, h * 0.985f, color, colorLight)
    }

    // ------------------------------------------------------------- structures

    private fun drawStructures(
        c: Canvas,
        w: Float,
        h: Float,
        horizon: Float,
        ground: Float,
        water: Boolean,
        sc: SceneDef,
        pal: Palette,
        rnd: Random,
        night: Boolean,
        battery: Boolean,
    ) {
        val baseY = if (water) horizon + h * 0.012f else ground + h * 0.01f
        val dark = if (night) mix(pal.near[0], 0xFF05070C.toInt(), 0.5f) else pal.near[0]
        val lightOn = if (night) pal.light else 0
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        val glowPaint = Paint(Paint.ANTI_ALIAS_FLAG)

        for (kind in sc.structures) {
            when (kind) {
                "skyline" -> {
                    var x = -w * 0.02f
                    for (i in 0 until 16) {
                        val bw = w * (0.03f + rnd.nextFloat() * 0.055f)
                        val bh = h * (0.03f + rnd.nextFloat() * 0.1f)
                        p.color = dark
                        c.drawRect(x, baseY - bh, x + bw, baseY + h * 0.02f, p)
                        if (rnd.nextFloat() > 0.7f) {
                            c.drawRect(x + bw * 0.45f, baseY - bh - h * 0.02f, x + bw * 0.45f + max(1.2f, w * 0.0025f), baseY - bh, p)
                        }
                        if (lightOn != 0 && !battery) {
                            val cols = max(1, (bw / (w * 0.011f)).toInt())
                            val rows = max(1, (bh / (h * 0.016f)).toInt())
                            for (cx in 0 until cols) for (cy in 0 until rows) {
                                if (rnd.nextFloat() > 0.55f) {
                                    p.color = alpha(lightOn, 0.35f + rnd.nextFloat() * 0.5f)
                                    c.drawRect(
                                        x + bw * 0.18f + cx * w * 0.011f,
                                        baseY - bh + h * 0.008f + cy * h * 0.016f,
                                        x + bw * 0.18f + cx * w * 0.011f + w * 0.005f,
                                        baseY - bh + h * 0.008f + cy * h * 0.016f + h * 0.006f,
                                        p,
                                    )
                                }
                            }
                        }
                        x += bw * (0.82f + rnd.nextFloat() * 0.4f)
                        if (x > w * 1.02f) break
                    }
                }
                "township" -> {
                    for (r in 0 until 2) {
                        val scale = 1f - r * 0.25f
                        val rowY = baseY - r * h * 0.045f
                        val step = w * (0.055f + rnd.nextFloat() * 0.02f)
                        var x = -w * 0.03f
                        while (x < w * 1.03f) {
                            val hw = step * (0.55f + rnd.nextFloat() * 0.3f)
                            val hh = h * (0.028f + rnd.nextFloat() * 0.02f) * scale
                            p.color = if (r == 0) dark else mix(pal.mid[0], pal.near[0], 0.5f)
                            c.drawRect(x, rowY - hh, x + hw, rowY, p)
                            path.reset()
                            path.moveTo(x - hw * 0.06f, rowY - hh)
                            path.lineTo(x + hw * 0.5f, rowY - hh - hh * 0.55f)
                            path.lineTo(x + hw * 1.06f, rowY - hh)
                            path.close()
                            c.drawPath(path, p)
                            if (lightOn != 0 && rnd.nextFloat() > 0.45f) {
                                p.color = alpha(lightOn, 0.4f + rnd.nextFloat() * 0.45f)
                                c.drawRect(x + hw * 0.22f, rowY - hh * 0.62f, x + hw * 0.4f, rowY - hh * 0.34f, p)
                                c.drawRect(x + hw * 0.62f, rowY - hh * 0.62f, x + hw * 0.8f, rowY - hh * 0.34f, p)
                            }
                            x += step
                        }
                    }
                    if (lightOn != 0) {
                        for (i in 0 until 7) {
                            val x = w * (0.06f + i * 0.14f)
                            p.color = alpha(lightOn, 0.5f)
                            c.drawRect(x, baseY - h * 0.07f, x + max(1f, w * 0.0018f), baseY, p)
                            glowPaint.shader = RadialGradient(
                                x, baseY - h * 0.072f, max(1f, h * 0.028f),
                                intArrayOf(alpha(lightOn, 0.55f), alpha(lightOn, 0f)),
                                floatArrayOf(0f, 1f),
                                Shader.TileMode.CLAMP,
                            )
                            c.drawRect(x - h * 0.03f, baseY - h * 0.1f, x + h * 0.03f, baseY - h * 0.04f, glowPaint)
                        }
                        glowPaint.shader = null
                    }
                }
                "towers" -> {
                    val tw = w * 0.075f
                    val th = h * 0.15f
                    for (i in 0 until 2) {
                        val x = w * (0.56f + i * 0.11f)
                        p.color = dark
                        path.reset()
                        path.moveTo(x, baseY)
                        path.cubicTo(x + tw * 0.32f, baseY - th * 0.4f, x + tw * 0.14f, baseY - th * 0.72f, x + tw * 0.28f, baseY - th)
                        path.lineTo(x + tw * 0.72f, baseY - th)
                        path.cubicTo(x + tw * 0.86f, baseY - th * 0.72f, x + tw * 0.68f, baseY - th * 0.4f, x + tw, baseY)
                        path.close()
                        c.drawPath(path, p)
                    }
                }
                "lighthouse" -> {
                    val x = w * 0.2f
                    val th = h * 0.16f
                    p.color = dark
                    path.reset()
                    path.moveTo(x, baseY)
                    path.lineTo(x + w * 0.008f, baseY - th)
                    path.lineTo(x + w * 0.026f, baseY - th)
                    path.lineTo(x + w * 0.034f, baseY)
                    path.close()
                    c.drawPath(path, p)
                    c.drawRect(x + w * 0.006f, baseY - th - h * 0.012f, x + w * 0.028f, baseY - th + h * 0.002f, p)
                    glowPaint.shader = RadialGradient(
                        x + w * 0.017f, baseY - th - h * 0.006f, max(1f, h * 0.05f),
                        intArrayOf(alpha(pal.light, if (night) 0.85f else 0.5f), alpha(pal.light, 0f)),
                        floatArrayOf(0f, 1f),
                        Shader.TileMode.CLAMP,
                    )
                    c.drawRect(x - h * 0.05f, baseY - th - h * 0.06f, x + h * 0.07f, baseY - th + h * 0.04f, glowPaint)
                    glowPaint.shader = null
                }
                "boats", "marina" -> {
                    val n = if (kind == "marina") 7 else 3
                    for (i in 0 until n) {
                        val x = w * (0.12f + rnd.nextFloat() * 0.72f)
                        val y = horizon + (if (kind == "marina") h * 0.02f else h * (0.03f + rnd.nextFloat() * 0.12f))
                        val bw = w * 0.014f
                        p.color = alpha(dark, 0.9f)
                        path.reset()
                        path.moveTo(x, y)
                        path.lineTo(x + bw, y)
                        path.lineTo(x + bw * 0.8f, y + h * 0.008f)
                        path.lineTo(x + bw * 0.2f, y + h * 0.008f)
                        path.close()
                        c.drawPath(path, p)
                        if (kind == "marina") {
                            c.drawRect(x + bw * 0.48f, y - h * 0.06f, x + bw * 0.48f + max(1f, w * 0.0015f), y, p)
                        }
                    }
                }
                "mine" -> {
                    for (i in 0 until 2) {
                        val x = w * (0.16f + i * 0.5f + rnd.nextFloat() * 0.1f)
                        val dh = h * 0.05f
                        p.color = mix(pal.mid[1], pal.near[0], 0.4f)
                        path.reset()
                        path.moveTo(x - w * 0.1f, baseY)
                        path.lineTo(x, baseY - dh)
                        path.lineTo(x + w * 0.12f, baseY)
                        path.close()
                        c.drawPath(path, p)
                    }
                    val hx = w * 0.7f
                    stroke.color = dark
                    stroke.strokeWidth = max(1.2f, w * 0.002f)
                    path.reset()
                    path.moveTo(hx, baseY)
                    path.lineTo(hx + w * 0.008f, baseY - h * 0.09f)
                    path.moveTo(hx + w * 0.03f, baseY)
                    path.lineTo(hx + w * 0.022f, baseY - h * 0.09f)
                    path.moveTo(hx - w * 0.006f, baseY - h * 0.09f)
                    path.lineTo(hx + w * 0.036f, baseY - h * 0.09f)
                    c.drawPath(path, stroke)
                }
                "church" -> {
                    val x = w * 0.68f
                    p.color = dark
                    c.drawRect(x, baseY - h * 0.045f, x + w * 0.035f, baseY + h * 0.005f, p)
                    c.drawRect(x + w * 0.035f, baseY - h * 0.105f, x + w * 0.05f, baseY - h * 0.045f, p)
                    path.reset()
                    path.moveTo(x + w * 0.034f, baseY - h * 0.105f)
                    path.lineTo(x + w * 0.0425f, baseY - h * 0.125f)
                    path.lineTo(x + w * 0.051f, baseY - h * 0.105f)
                    path.close()
                    c.drawPath(path, p)
                }
                "union" -> {
                    val x = w * 0.34f
                    p.color = dark
                    path.reset()
                    path.moveTo(x, baseY)
                    path.lineTo(x, baseY - h * 0.05f)
                    path.quadTo(x + w * 0.09f, baseY - h * 0.1f, x + w * 0.18f, baseY - h * 0.05f)
                    path.lineTo(x + w * 0.18f, baseY)
                    path.close()
                    c.drawPath(path, p)
                    c.drawCircle(x + w * 0.09f, baseY - h * 0.075f, h * 0.022f, p)
                }
                "town", "rooftops" -> {
                    val n = if (kind == "town") 9 else 6
                    var x = -w * 0.02f
                    for (i in 0 until n) {
                        val bw = w * (0.035f + rnd.nextFloat() * 0.05f)
                        val bh = h * (0.015f + rnd.nextFloat() * 0.035f)
                        p.color = if (kind == "rooftops") mix(0xFFE8E4DA.toInt(), pal.near[0], if (night) 0.75f else 0.35f) else dark
                        c.drawRect(x, baseY - bh, x + bw, baseY + h * 0.01f, p)
                        if (kind == "rooftops") {
                            path.reset()
                            path.moveTo(x - bw * 0.08f, baseY - bh)
                            path.lineTo(x + bw * 0.5f, baseY - bh - bh * 0.8f)
                            path.lineTo(x + bw * 1.08f, baseY - bh)
                            path.close()
                            p.color = mix(pal.accent, 0xFF20181A.toInt(), if (night) 0.7f else 0.25f)
                            c.drawPath(path, p)
                        }
                        if (lightOn != 0 && rnd.nextFloat() > 0.5f) {
                            p.color = alpha(lightOn, 0.45f)
                            c.drawRect(x + bw * 0.3f, baseY - bh * 0.6f, x + bw * 0.5f, baseY - bh * 0.3f, p)
                        }
                        x += bw * (0.9f + rnd.nextFloat() * 0.5f)
                    }
                }
                "vineyards" -> {
                    stroke.color = alpha(mix(pal.mid[1], 0xFF000000.toInt(), 0.25f), 0.55f)
                    stroke.strokeWidth = max(1f, w * 0.0015f)
                    for (i in 0 until 14) {
                        val y = baseY - h * 0.005f + i * h * 0.012f
                        path.reset()
                        path.moveTo(0f, y)
                        path.lineTo(w, y + h * 0.004f)
                        c.drawPath(path, stroke)
                    }
                }
            }
        }
    }

    // ------------------------------------------------------------------ draw

    fun draw(canvas: Canvas, b: Built, t: Float, fx: Fx, dt: Float = 1f / 60f) {
        val w = b.width.toFloat()
        val h = b.height.toFloat()
        val m = b.mood

        canvas.drawBitmap(b.sky, 0f, 0f, null)

        val drift = (t * b.cloudSpeed * w) % w
        val dst = RectF()
        val cloudH = h * 0.55f
        dst.set(-drift, 0f, -drift + 2f * w, cloudH)
        canvas.drawBitmap(b.clouds, null, dst, bitmapPaint)
        dst.set(w - drift, 0f, 2f * w - drift, cloudH)
        canvas.drawBitmap(b.clouds, null, dst, bitmapPaint)

        canvas.drawBitmap(b.land, 0f, 0f, null)

        if (b.waterActive) drawWater(canvas, b, t, w, h)

        drawForeground(canvas, b, t, w, h)

        if (m.rain > 0.05f) drawRain(canvas, b, t, w, h)

        if (b.spray.isNotEmpty()) {
            paint.style = Paint.Style.FILL
            for (i in b.spray.indices step 4) {
                val y = b.spray[i + 1] * h - ((t * b.spray[i + 3] * 30f) % (h * 0.06f))
                paint.color = alpha(0xFFEAF6FA.toInt(), 0.16f)
                canvas.drawCircle(b.spray[i] * w + sin(t * 2f + b.spray[i + 1] * 20f) * w * 0.01f, y, b.spray[i + 2], paint)
            }
        }

        if (m.id == "fog") drawFog(canvas, b, t, w, h)

        drawLightning(canvas, b, t, fx, dt, w, h)

        // Fine grain: breaks up gradient banding the way film does, and gives the flat
        // vector layers a photographic texture.
        if (b.grain != null) {
            paint.style = Paint.Style.FILL
            paint.shader = b.grain
            canvas.drawRect(0f, 0f, w, h, paint)
            paint.shader = null
        }

        if (b.vignette != null) {
            paint.shader = b.vignette
            paint.style = Paint.Style.FILL
            canvas.drawRect(0f, 0f, w, h, paint)
            paint.shader = null
        }
    }

    private fun drawWater(canvas: Canvas, b: Built, t: Float, w: Float, h: Float) {
        val top = b.waterTop
        val bottom = b.waterBottom
        val span = bottom - top
        val colX = b.sunColX * w

        if (b.sunColumnShader != null && b.sunStrength > 0.05f) {
            paint.style = Paint.Style.FILL
            paint.shader = b.sunColumnShader
            val halfW = w * 0.1f
            for (i in 0 until 26) {
                val y = top + span * (i / 26f)
                val wob = sin(t * 0.9f + i * 0.7f) * w * 0.006f
                val ww = halfW * (0.35f + i / 20f) * (0.85f + 0.15f * sin(t * 1.7f + i))
                canvas.drawRect(colX - ww / 2f + wob, y, colX + ww / 2f + wob, y + max(1f, span * 0.008f), paint)
            }
            paint.shader = null
        }

        val n = if (b.battery) 26 else 56
        paint.style = Paint.Style.FILL
        for (i in 0 until n) {
            val y = top + span * (0.06f + ((i * 37) % 100) / 100f * 0.9f)
            val x = ((sin(i * 97.13f) * 0.5f + 0.5f) * w + t * (12f + (i % 7) * 6f)) % w
            val len = w * (0.02f + ((i * 13) % 10) / 100f)
            val a = 0.05f + 0.09f * (0.5f + 0.5f * sin(t * 1.6f + i))
            paint.color = alpha(mix(b.palette.water[0], 0xFFFFFFFF.toInt(), 0.7f), a * (0.4f + (y - top) / span))
            canvas.drawRect(x, y, x + len, y + max(1f, span * 0.006f), paint)
        }

        if (b.mood.rain > 0.2f && !b.battery) {
            stroke.style = Paint.Style.STROKE
            stroke.strokeWidth = max(0.7f, h * 0.0012f)
            for (i in 0 until 26) {
                val phase = (t * 0.55f + i * 0.31f) % 1f
                val x = ((i * 73) % 100) / 100f * w
                val y = top + span * (0.1f + ((i * 41) % 90) / 100f * 0.85f)
                stroke.color = alpha(0xFFDFF1F6.toInt(), (1f - phase) * 0.22f)
                canvas.drawOval(
                    RectF(x - phase * w * 0.018f, y - phase * h * 0.006f, x + phase * w * 0.018f, y + phase * h * 0.006f),
                    stroke,
                )
            }
        }
    }

    private fun drawRain(canvas: Canvas, b: Built, t: Float, w: Float, h: Float) {
        val m = b.mood
        val wind = 0.16f + m.wind * 0.4f
        stroke.style = Paint.Style.STROKE
        stroke.strokeWidth = max(0.8f, h * 0.0016f)
        stroke.color = alpha(0xFFCFE6F2.toInt(), 0.3f * (0.4f + m.rain * 0.6f))
        val drops = b.drops
        var i = 0
        while (i < drops.size) {
            val y = ((drops[i + 1] + t * drops[i + 3] * 0.55f) % 1.05f) * h
            val x = ((drops[i] + t * drops[i + 3] * wind * 0.12f) % 1.05f) * w
            val len = drops[i + 2] * h
            canvas.drawLine(x, y, x - len * wind * 0.9f, y + len, stroke)
            i += 5
        }
    }

    private fun drawFog(canvas: Canvas, b: Built, t: Float, w: Float, h: Float) {
        val horizon = b.geo.horizon
        paint.style = Paint.Style.FILL
        for (i in 0 until 3) {
            val y = horizon - h * 0.05f + i * h * 0.06f
            val shift = sin(t * 0.25f + i) * 0.15f
            paint.shader = LinearGradient(
                0f, y - h * 0.06f, 0f, y + h * 0.06f,
                intArrayOf(
                    alpha(0xFFE6EEF2.toInt(), 0f),
                    alpha(0xFFE6EEF2.toInt(), 0.3f - i * 0.06f),
                    alpha(0xFFE6EEF2.toInt(), 0f),
                ),
                floatArrayOf(0f, 0.5f, 1f),
                Shader.TileMode.CLAMP,
            )
            canvas.drawRect(shift * w, y - h * 0.06f, shift * w + w, y + h * 0.06f, paint)
        }
        paint.shader = null
    }

    private fun drawLightning(canvas: Canvas, b: Built, t: Float, fx: Fx, dt: Float, w: Float, h: Float) {
        if (b.mood.id != "storm" && b.mood.id != "rain") return
        fx.next -= dt
        if (fx.next <= 0f) {
            val rnd = Random(b.lightningSeed + (t * 1000).toLong())
            fx.next = 3.5f + rnd.nextFloat() * 7f
            fx.flash = 1f
            val horizon = b.geo.horizon
            val x0 = w * (0.15f + rnd.nextFloat() * 0.7f)
            val pts = ArrayList<Float>()
            var x = x0
            var y = h * 0.04f
            pts += x
            pts += y
            val steps = 9
            for (i in 0 until steps) {
                y += (horizon - h * 0.04f) / steps
                x += (rnd.nextFloat() - 0.5f) * w * 0.045f
                pts += x
                pts += y
            }
            fx.bolt = pts.toFloatArray()
        }
        if (fx.flash > 0f) {
            paint.style = Paint.Style.FILL
            paint.color = alpha(0xFFDCE9FF.toInt(), fx.flash * 0.42f)
            canvas.drawRect(0f, 0f, w, h, paint)
            val bolt = fx.bolt
            if (bolt != null && fx.flash > 0.35f) {
                stroke.style = Paint.Style.STROKE
                stroke.strokeWidth = max(1.4f, w * 0.0022f)
                stroke.color = alpha(0xFFF2F7FF.toInt(), fx.flash * 0.9f)
                path.reset()
                path.moveTo(bolt[0], bolt[1])
                var i = 2
                while (i + 1 < bolt.size) {
                    path.lineTo(bolt[i], bolt[i + 1])
                    i += 2
                }
                canvas.drawPath(path, stroke)
            }
            fx.flash = max(0f, fx.flash - 0.06f)
        }
    }

    private fun drawForeground(canvas: Canvas, b: Built, t: Float, w: Float, h: Float) {
        val fg = b.fg
        val wind = b.mood.wind
        val sway = 0.35f + wind * 1.15f
        val base = fg.groundY

        when (fg.kind) {
            "palms" -> {
                stroke.style = Paint.Style.STROKE
                stroke.strokeCap = Paint.Cap.ROUND
                for (palm in fg.palms) {
                    val x = palm.x * w
                    val th = palm.height * h
                    val bend = (palm.lean + sin(t * 0.9f + palm.phase) * 0.05f * sway) * th * 0.5f
                    stroke.color = fg.color
                    stroke.strokeWidth = max(2f, w * 0.005f)
                    path.reset()
                    path.moveTo(x, base)
                    path.quadTo(x + bend * 0.4f, base - th * 0.6f, x + bend, base - th)
                    canvas.drawPath(path, stroke)
                    val topX = x + bend
                    val topY = base - th
                    for (f in 0 until palm.fronds) {
                        val a = (-PI.toFloat() / 2f) + (f - (palm.fronds - 1) / 2f) * 0.44f +
                            sin(t * 1.4f + palm.phase + f) * 0.06f * sway
                        val len = th * (0.34f + (f % 3) * 0.06f)
                        path.reset()
                        path.moveTo(topX, topY)
                        path.quadTo(
                            topX + cos(a) * len * 0.6f,
                            topY + sin(a) * len * 0.6f,
                            topX + cos(a) * len,
                            topY + sin(a) * len + len * 0.35f,
                        )
                        stroke.strokeWidth = max(1.5f, w * 0.0032f)
                        canvas.drawPath(path, stroke)
                    }
                }
            }
            "acacia" -> {
                paint.style = Paint.Style.FILL
                stroke.style = Paint.Style.STROKE
                stroke.strokeWidth = max(1.6f, w * 0.0035f)
                for (tree in fg.trees) {
                    val x = tree.x * w
                    val th = tree.height * h
                    val s = sin(t * 0.8f + tree.phase) * 0.012f * sway
                    paint.color = fg.color
                    stroke.color = fg.color
                    path.reset()
                    path.moveTo(x, base)
                    path.quadTo(x + th * 0.05f, base - th * 0.5f, x + th * (0.05f + s), base - th * 0.72f)
                    canvas.drawPath(path, stroke)
                    canvas.drawOval(
                        RectF(x + th * 0.07f - th * 0.34f, base - th * 0.78f - th * 0.11f, x + th * 0.07f + th * 0.34f, base - th * 0.78f + th * 0.11f),
                        paint,
                    )
                    canvas.drawOval(
                        RectF(x + th * 0.02f - th * 0.22f, base - th * 0.85f - th * 0.09f, x + th * 0.02f + th * 0.22f, base - th * 0.85f + th * 0.09f),
                        paint,
                    )
                }
            }
            "oaks" -> {
                paint.style = Paint.Style.FILL
                paint.color = fg.color
                for (oak in fg.oaks) {
                    val x = oak.x * w
                    val r = oak.r * h
                    val s = sin(t * 0.7f + oak.phase) * 0.02f * sway
                    canvas.drawRect(x - r * 0.1f, base - r * 1.6f, x + r * 0.1f, base + r * 0.1f, paint)
                    canvas.drawCircle(x + s * r, base - r * 2f, r, paint)
                    canvas.drawCircle(x - r * 0.7f, base - r * 1.6f, r * 0.7f, paint)
                    canvas.drawCircle(x + r * 0.7f, base - r * 1.6f, r * 0.7f, paint)
                }
            }
            else -> {
                stroke.style = Paint.Style.STROKE
                stroke.strokeCap = Paint.Cap.ROUND
                stroke.color = fg.colorLight
                val blades = fg.blades
                var i = 0
                while (i < blades.size) {
                    val x = blades[i] * w
                    val bh = blades[i + 1] * h
                    val bend = blades[i + 2] * bh * 0.4f + sin(t * 1.5f + blades[i + 3] + x * 0.004f) * bh * 0.22f * sway
                    stroke.strokeWidth = max(0.8f, blades[i + 4] * (w / 1400f))
                    path.reset()
                    path.moveTo(x, base)
                    path.quadTo(x + bend * 0.3f, base - bh * 0.55f, x + bend, base - bh)
                    canvas.drawPath(path, stroke)
                    i += 5
                }
            }
        }
    }

    // ----------------------------------------------------------------- utils

    /** Tileable ±noise, drawn once per frame at very low alpha. */
    private fun buildGrain(rnd: Random): Bitmap {
        val size = 256
        val bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val px = IntArray(size * size)
        for (i in px.indices) {
            val a = rnd.nextInt(22) shl 24
            px[i] = a or (if (rnd.nextBoolean()) 0x00FFFFFF else 0x00000000)
        }
        bmp.setPixels(px, 0, size, 0, 0, size, size)
        return bmp
    }

    private fun ridgePath(rnd: Random, w: Float, base: Float, amp: Float, points: Int, sharp: Boolean): Path {
        val f = FloatArray(4) { 0.6f + rnd.nextFloat() * 1.8f }
        val ph = FloatArray(4) { rnd.nextFloat() * PI.toFloat() * 2f }
        val a = floatArrayOf(1f, 0.55f, 0.28f, 0.14f)
        val p = Path()
        // 4x the sample density: silhouettes curve instead of showing polygon corners.
        val steps = points * 4
        for (i in 0..steps) {
            val x = i.toFloat() / steps
            var v = 0f
            for (k in 0..3) v += a[k] * sin(x * f[k] * PI.toFloat() * 2f + ph[k])
            v = if (sharp) abs(v) else v * 0.6f + 0.4f
            val y = base - amp * (v * 0.5f + 0.5f).coerceIn(0f, 1f)
            if (i == 0) p.moveTo(x * w, y) else p.lineTo(x * w, y)
        }
        return p
    }

    private fun fillRidge(c: Canvas, ridge: Path, w: Float, bottom: Float, color: Int) {
        val p = Path(ridge)
        p.lineTo(w * 1.02f, bottom)
        p.lineTo(-w * 0.02f, bottom)
        p.close()
        paint.style = Paint.Style.FILL
        paint.shader = null
        paint.color = color
        val bounds = RectF()
        p.computeBounds(bounds, true)
        if (bounds.height() > 2f) {
            // Crest catches the sky, base settles into shadow: aerial perspective instead of a flat cut-out.
            paint.shader = LinearGradient(
                0f, bounds.top, 0f, bottom,
                intArrayOf(mix(color, ridgeHaze, 0.22f), color, mix(color, 0xFF05080D.toInt(), 0.16f)),
                floatArrayOf(0f, 0.55f, 1f),
                Shader.TileMode.CLAMP,
            )
        }
        c.drawPath(p, paint)
        paint.shader = null
    }

    private fun mountainRange(
        c: Canvas,
        rnd: Random,
        w: Float,
        baseY: Float,
        height: Float,
        bottom: Float,
        color: Int,
        peaks: Int,
    ) {
        val xs = FloatArray(peaks) { 0.08f + (0.84f * (it + rnd.nextFloat() * 0.7f)) / peaks }
        xs.sort()
        val jitter = 0.9f + 0.1f * rnd.nextFloat()
        val p = Path()
        val steps = 120
        for (i in 0..steps) {
            val x = i.toFloat() / steps
            var best = 0f
            for (k in xs.indices) {
                val d = abs(x - xs[k])
                val hk = 1f - d / 0.42f
                if (hk > 0f) best = max(best, hk.pow(1.35f))
            }
            val y = baseY - height * best * jitter
            if (i == 0) p.moveTo(x * w, y) else p.lineTo(x * w, y)
        }
        fillRidge(c, p, w, bottom, color)
    }

    companion object {
        private val WATER_KINDS = setOf("ocean", "lagoon", "canals", "river")

        fun alpha(color: Int, a: Float): Int {
            val v = (a.coerceIn(0f, 1f) * 255f).toInt()
            return (color and 0x00FFFFFF) or (v shl 24)
        }

        fun mix(a: Int, b: Int, t: Float): Int {
            val k = t.coerceIn(0f, 1f)
            return android.graphics.Color.rgb(
                (android.graphics.Color.red(a) + (android.graphics.Color.red(b) - android.graphics.Color.red(a)) * k).toInt(),
                (android.graphics.Color.green(a) + (android.graphics.Color.green(b) - android.graphics.Color.green(a)) * k).toInt(),
                (android.graphics.Color.blue(a) + (android.graphics.Color.blue(b) - android.graphics.Color.blue(a)) * k).toInt(),
            )
        }

        fun seedOf(value: String): Long {
            var h = -3750763034362895579L
            for (c in value) h = (h xor c.code.toLong()) * 1099511628211L
            return h
        }

        private fun coerce(v: Float, lo: Float, hi: Float): Float = v.coerceIn(lo, hi)
    }
}
