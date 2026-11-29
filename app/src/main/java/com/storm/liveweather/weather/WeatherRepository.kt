package com.storm.liveweather.weather

import android.content.Context
import com.storm.liveweather.data.StormLocation
import com.storm.liveweather.data.StormPrefs
import com.storm.liveweather.data.WeatherNow
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/**
 * Live conditions from Open-Meteo — a free, key-less forecast API (CC BY 4.0).
 * Results are cached for 15 minutes and reused offline, which keeps STORM inside
 * the free tier and costs the user nothing.
 */
object WeatherRepository {

    private const val TTL_MS = 15 * 60 * 1000L
    private const val ENDPOINT = "https://api.open-meteo.com/v1/forecast"

    fun cached(context: Context, location: StormLocation): WeatherNow? {
        val prefs = StormPrefs.of(context)
        if (prefs.weatherLocationId != location.id) return null
        val raw = prefs.weatherJson ?: return null
        if (System.currentTimeMillis() - prefs.weatherFetchedAt > TTL_MS) return null
        return parse(raw)
    }

    fun cachedOrStale(context: Context, location: StormLocation): WeatherNow? {
        val prefs = StormPrefs.of(context)
        if (prefs.weatherLocationId != location.id) return null
        return prefs.weatherJson?.let { parse(it) }
    }

    suspend fun refresh(context: Context, location: StormLocation): WeatherNow? =
        withContext(Dispatchers.IO) {
            try {
                val url = URL(
                    "$ENDPOINT?latitude=${location.latitude}&longitude=${location.longitude}" +
                        "&current=temperature_2m,weather_code,wind_speed_10m,is_day&timezone=auto"
                )
                val conn = url.openConnection() as HttpURLConnection
                conn.connectTimeout = 8000
                conn.readTimeout = 8000
                conn.requestMethod = "GET"
                conn.setRequestProperty("User-Agent", "STORM-LiveWeather/1.0 (Android)")
                try {
                    if (conn.responseCode !in 200..299) return@withContext null
                    val body = conn.inputStream.bufferedReader().use { it.readText() }
                    val parsed = parse(body) ?: return@withContext null
                    val prefs = StormPrefs.of(context)
                    prefs.weatherJson = body
                    prefs.weatherLocationId = location.id
                    prefs.weatherFetchedAt = System.currentTimeMillis()
                    parsed
                } finally {
                    conn.disconnect()
                }
            } catch (e: Exception) {
                // Offline or throttled: the UI keeps showing the last known conditions
                // and the scene falls back to the saved scene rather than inventing weather.
                null
            }
        }

    fun parse(raw: String): WeatherNow? = try {
        val current = JSONObject(raw).optJSONObject("current") ?: return null
        val time = current.optString("time", "")
        val hour = if (time.length >= 13) time.substring(11, 13).toIntOrNull() ?: 12 else 12
        WeatherNow(
            code = current.optInt("weather_code", 0),
            temperature = current.optDouble("temperature_2m", 0.0),
            windKph = current.optDouble("wind_speed_10m", 0.0),
            isDay = current.optInt("is_day", 1) == 1,
            hour = hour,
            fetchedAt = System.currentTimeMillis(),
        )
    } catch (e: Exception) {
        null
    }
}
