package com.storm.liveweather.data

import java.util.Calendar

/** Resolves what the wallpaper should show right now — shared by the app and the wallpaper. */
object SceneState {

    fun mood(mode: String, moodId: String, weather: WeatherNow?): Mood {
        if (mode == StormPrefs.MODE_AUTO && weather != null) return weather.mood()
        return Mood.fromId(moodId)
    }

    fun time(mode: String, timeId: String, weather: WeatherNow?): TimeMode {
        val chosen = TimeMode.fromId(timeId)
        if (chosen != TimeMode.AUTO) return chosen
        if (mode == StormPrefs.MODE_AUTO && weather != null) {
            if (!weather.isDay) return TimeMode.NIGHT
            return if (weather.hour >= 17 || weather.hour <= 6) TimeMode.DUSK else TimeMode.DAY
        }
        val hour = Calendar.getInstance().get(Calendar.HOUR_OF_DAY)
        return when {
            hour >= 20 || hour < 5 -> TimeMode.NIGHT
            hour >= 17 || hour <= 6 -> TimeMode.DUSK
            else -> TimeMode.DAY
        }
    }

    /** True when the scene on screen is driven by real, current conditions. */
    fun isLive(mode: String, weather: WeatherNow?): Boolean =
        mode == StormPrefs.MODE_AUTO && weather != null
}
