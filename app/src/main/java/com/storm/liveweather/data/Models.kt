package com.storm.liveweather.data

import android.content.Context
import android.graphics.Color
import org.json.JSONObject

/** Weather scenes a wallpaper can show. Values drive the renderer's weather model. */
enum class Mood(
    val id: String,
    val label: String,
    val cover: Float,
    val rain: Float,
    val wind: Float,
    val sun: Float,
    val dark: Float,
) {
    CLEAR("clear", "Clear", 0.10f, 0f, 0.22f, 1f, 0f),
    PARTLY("partly", "Partly cloudy", 0.40f, 0f, 0.38f, 0.8f, 0.05f),
    CLOUDY("cloudy", "Cloudy", 0.86f, 0f, 0.5f, 0.14f, 0.16f),
    RAIN("rain", "Rain", 0.96f, 0.62f, 0.55f, 0f, 0.28f),
    STORM("storm", "Thunderstorm", 1f, 1f, 0.95f, 0f, 0.44f),
    WINDY("windy", "Windy", 0.5f, 0f, 1f, 0.72f, 0.05f),
    FOG("fog", "Fog", 0.72f, 0f, 0.15f, 0.24f, 0.1f);

    companion object {
        fun fromId(id: String?): Mood = values().firstOrNull { it.id == id } ?: CLEAR

        /** Maps a WMO weather code onto a scene. Never invents conditions. */
        fun fromWeather(code: Int, windKph: Double, isDay: Boolean): Mood {
            if (!isDay) return if (code >= 95) STORM else if (code >= 61) RAIN else CLEAR
            return when {
                code >= 95 -> STORM
                code >= 80 || code in 51..67 -> RAIN
                code == 45 || code == 48 -> FOG
                code == 3 -> CLOUDY
                code == 1 || code == 2 -> if (windKph >= 34) WINDY else PARTLY
                else -> if (windKph >= 34) WINDY else CLEAR
            }
        }
    }
}

/**
 * Performance profiles. They trade frame rate and particle density for battery
 * life; the scene is always baked at native resolution, so no profile upscales.
 */
enum class Quality(
    val id: String,
    val label: String,
    val description: String,
    val fps: Int,
    val lightParticles: Boolean,
) {
    ULTRA("ultra", "Ultra", "Native resolution, 60 fps, full detail.", 60, false),
    BALANCED("balanced", "Balanced", "Native resolution, 45 fps, full detail.", 45, false),
    BATTERY("battery", "Battery", "30 fps and lighter particles, for long days.", 30, true);

    companion object {
        fun fromId(id: String?): Quality = values().firstOrNull { it.id == id } ?: ULTRA
    }
}

/** Ambience sources, each with its own toggle and volume under one master mute. */
enum class SoundBus(val id: String, val label: String, val hint: String) {
    RAIN("rain", "Rain", "Steady rainfall and fine drips"),
    THUNDER("thunder", "Thunder", "Distant rumbles and close cracks"),
    WIND("wind", "Wind", "Breeze through grass and trees"),
    OCEAN("ocean", "Ocean", "Swell breaking on the shoreline"),
    BIRDS("birds", "Birds", "Daytime birdsong on clear days"),
    NIGHT("night", "Night", "Crickets after dark");

    companion object {
        fun fromId(id: String?): SoundBus = values().firstOrNull { it.id == id } ?: RAIN
    }
}

enum class TimeMode {
    AUTO, DAY, DUSK, NIGHT;

    companion object {
        fun fromId(id: String?): TimeMode =
            values().firstOrNull { it.name.equals(id, ignoreCase = true) } ?: AUTO
    }
}

class Palette(
    val skyDay: IntArray,
    val skyDusk: IntArray,
    val skyNight: IntArray,
    val sun: Int,
    val moon: Int,
    val far: IntArray,
    val mid: IntArray,
    val near: IntArray,
    val water: IntArray,
    val accent: Int,
    val light: Int,
) {
    fun sky(night: Boolean, dusk: Boolean): IntArray = when {
        night -> skyNight
        dusk -> skyDusk
        else -> skyDay
    }
}

class SceneDef(
    val terrain: String,
    val water: String,
    val foreground: String,
    val structures: List<String>,
    val vegetation: String,
)

data class StormLocation(
    val id: String,
    val name: String,
    val province: String,
    val latitude: Double,
    val longitude: Double,
    val archetype: String,
    val collection: String,
    val scene: SceneDef,
    val palette: Palette,
    val blurb: String,
)

data class CollectionInfo(val id: String, val name: String, val blurb: String)

data class WeatherNow(
    val code: Int,
    val temperature: Double,
    val windKph: Double,
    val isDay: Boolean,
    val hour: Int,
    val fetchedAt: Long,
) {
    val label: String
        get() = when {
            code >= 95 -> "Thunderstorm"
            code >= 80 -> "Showers"
            code >= 61 -> "Rain"
            code >= 51 -> "Drizzle"
            code == 45 || code == 48 -> "Fog"
            code == 3 -> "Overcast"
            code == 2 -> "Partly cloudy"
            code == 1 -> "Mainly clear"
            else -> "Clear"
        }

    fun mood(): Mood = Mood.fromWeather(code, windKph, isDay)
}

/** Loads the bundled South African location catalogue (assets/locations.json). */
object SceneCatalog {

    @Volatile
    private var cached: List<StormLocation>? = null

    @Volatile
    private var cachedCollections: List<CollectionInfo> = emptyList()

    @Volatile
    private var attribution: String = "Weather data by Open-Meteo.com (CC BY 4.0)"

    fun locations(context: Context): List<StormLocation> {
        cached?.let { return it }
        synchronized(this) {
            cached?.let { return it }
            val parsed = parse(context)
            cached = parsed
            return parsed
        }
    }

    fun collections(context: Context): List<CollectionInfo> {
        locations(context)
        return cachedCollections
    }

    fun attribution(context: Context): String {
        locations(context)
        return attribution
    }

    fun byId(context: Context, id: String?): StormLocation {
        val all = locations(context)
        return all.firstOrNull { it.id == id } ?: all.first()
    }

    private fun parse(context: Context): List<StormLocation> {
        val raw = context.assets.open("locations.json").bufferedReader().use { it.readText() }
        val root = JSONObject(raw)
        attribution = root.optString("attribution", attribution)

        val collections = mutableListOf<CollectionInfo>()
        val colArray = root.optJSONArray("collections")
        if (colArray != null) {
            for (i in 0 until colArray.length()) {
                val c = colArray.getJSONObject(i)
                collections += CollectionInfo(
                    id = c.getString("id"),
                    name = c.getString("name"),
                    blurb = c.optString("blurb"),
                )
            }
        }
        cachedCollections = collections

        val array = root.getJSONArray("locations")
        val out = ArrayList<StormLocation>(array.length())
        for (i in 0 until array.length()) {
            val o = array.getJSONObject(i)
            val sceneObj = o.getJSONObject("scene")
            val structures = mutableListOf<String>()
            val st = sceneObj.optJSONArray("structures")
            if (st != null) for (k in 0 until st.length()) structures += st.getString(k)

            out += StormLocation(
                id = o.getString("id"),
                name = o.getString("name"),
                province = o.getString("province"),
                latitude = o.getDouble("latitude"),
                longitude = o.getDouble("longitude"),
                archetype = o.optString("archetype"),
                collection = o.optString("collection"),
                scene = SceneDef(
                    terrain = sceneObj.optString("terrain", "hills"),
                    water = sceneObj.optString("water", "none"),
                    foreground = sceneObj.optString("foreground", "grass"),
                    structures = structures,
                    vegetation = sceneObj.optString("vegetation", "none"),
                ),
                palette = parsePalette(o.getJSONObject("palette")),
                blurb = o.optString("blurb"),
            )
        }
        return out
    }

    private fun parsePalette(o: JSONObject) = Palette(
        skyDay = colors(o, "skyDay"),
        skyDusk = colors(o, "skyDusk"),
        skyNight = colors(o, "skyNight"),
        sun = Color.parseColor(o.optString("sun", "#fff2c8")),
        moon = Color.parseColor(o.optString("moon", "#e8eefb")),
        far = colors(o, "far"),
        mid = colors(o, "mid"),
        near = colors(o, "near"),
        water = colors(o, "water"),
        accent = Color.parseColor(o.optString("accent", "#f2b46b")),
        light = Color.parseColor(o.optString("light", "#ffdca8")),
    )

    private fun colors(o: JSONObject, key: String): IntArray {
        val a = o.getJSONArray(key)
        val out = IntArray(a.length())
        for (i in 0 until a.length()) out[i] = Color.parseColor(a.getString(i))
        return out
    }
}
