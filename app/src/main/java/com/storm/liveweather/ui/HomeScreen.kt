package com.storm.liveweather.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.storm.liveweather.data.Mood
import com.storm.liveweather.data.StormPrefs
import com.storm.liveweather.data.TimeMode
import kotlin.math.roundToInt

@Composable
fun HomeScreen(state: StormState, onOpenLocations: () -> Unit, onOpenPreview: () -> Unit) {
    val scope = rememberCoroutineScope()
    val location = state.location

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(StormBg)
            .verticalScroll(rememberScrollState())
    ) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 14.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("STORM", color = StormInk, fontSize = 15.sp, fontWeight = FontWeight.Bold, letterSpacing = 3.sp)
            Spacer(Modifier.width(9.dp))
            Text("LIVE WEATHER", color = StormMuted, fontSize = 10.sp, letterSpacing = 1.6.sp)
            Spacer(Modifier.weight(1f))
            FreePill()
        }

        Box(Modifier.fillMaxWidth().aspectRatio(0.82f)) {
            SceneCanvas(
                location = location,
                mood = state.mood,
                time = state.time,
                battery = state.battery,
                modifier = Modifier.fillMaxSize(),
            )
            Box(
                Modifier.fillMaxSize().background(
                    Brush.verticalGradient(
                        0f to Color(0x55000000),
                        0.32f to Color.Transparent,
                        0.6f to Color.Transparent,
                        1f to StormBg,
                    )
                )
            )
            Row(
                modifier = Modifier.align(Alignment.TopEnd).padding(16.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                LiveBadge(state.isLive)
            }
            Column(Modifier.align(Alignment.BottomStart).padding(20.dp)) {
                Text(
                    text = location.name,
                    color = StormInk,
                    fontSize = 30.sp,
                    fontWeight = FontWeight.SemiBold,
                    letterSpacing = (-0.4).sp,
                    lineHeight = 34.sp,
                )
                Spacer(Modifier.height(5.dp))
                Text(
                    text = "${location.province} · ${location.blurb}",
                    color = StormInk.copy(alpha = 0.76f),
                    fontSize = 12.sp,
                    lineHeight = 17.sp,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                Spacer(Modifier.height(8.dp))
                Text(
                    text = weatherLine(state),
                    color = StormInk.copy(alpha = 0.92f),
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Medium,
                )
            }
        }

        Column(
            modifier = Modifier.padding(horizontal = 18.dp, vertical = 20.dp),
            verticalArrangement = Arrangement.spacedBy(20.dp),
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(9.dp)) {
                SectionLabel("Wallpaper mode")
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    StormChip("Auto live weather", state.isAuto) {
                        state.chooseMode(StormPrefs.MODE_AUTO)
                        state.refresh(scope)
                    }
                    StormChip("Manual", !state.isAuto) {
                        state.chooseMode(StormPrefs.MODE_MANUAL)
                    }
                }
                Text(
                    text = if (state.isAuto) {
                        "The scene follows the real forecast for ${location.name}."
                    } else {
                        "Choose any scene by hand. Live weather is paused."
                    },
                    color = StormMuted,
                    fontSize = 11.5.sp,
                    lineHeight = 16.sp,
                )
            }

            Column(verticalArrangement = Arrangement.spacedBy(9.dp)) {
                SectionLabel("Weather scene")
                LazyRow(horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                    items(Mood.values().toList()) { mood ->
                        StormChip(
                            label = mood.label,
                            selected = state.mood == mood && !state.isAuto,
                            enabled = !state.isAuto,
                        ) { state.chooseMood(mood.id) }
                    }
                }
                if (state.isAuto) {
                    Text(
                        "Locked to live weather. Switch to manual to pick a scene.",
                        color = StormMuted,
                        fontSize = 11.5.sp,
                    )
                }
            }

            Column(verticalArrangement = Arrangement.spacedBy(9.dp)) {
                SectionLabel("Time of day")
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    TimeMode.values().forEach { mode ->
                        StormChip(
                            label = when (mode) {
                                TimeMode.AUTO -> "Auto"
                                TimeMode.DAY -> "Day"
                                TimeMode.DUSK -> "Dusk"
                                TimeMode.NIGHT -> "Night"
                            },
                            selected = state.timeId == mode.name,
                        ) { state.chooseTime(mode.name) }
                    }
                }
            }

            Divider()

            StormSwitchRow(
                title = "Battery saving",
                subtitle = "30 fps, lighter particles and a lower render scale.",
                checked = state.battery,
                onCheckedChange = state::setBatterySaver,
            )

            Divider()

            StormButton("Choose a location", primary = false, onClick = onOpenLocations)
            StormButton("Preview & set wallpaper", primary = true, onClick = onOpenPreview)

            Text(
                "Free forever — every location, scene and animation included. No subscriptions, no premium packs.",
                color = StormMuted,
                fontSize = 11.sp,
                lineHeight = 15.sp,
            )
            Text(state.attribution, color = StormMuted.copy(alpha = 0.7f), fontSize = 10.sp)
            Spacer(Modifier.height(6.dp))
        }
    }
}

private fun weatherLine(state: StormState): String {
    val weather = state.weather
    return when {
        state.isLive && weather != null ->
            "${weather.label} · ${weather.temperature.roundToInt()}° · wind ${weather.windKph.roundToInt()} km/h"
        state.isAuto -> "Live weather unavailable — showing your saved scene"
        else -> "${state.mood.label} scene · live weather paused"
    }
}

@Composable
fun LiveBadge(live: Boolean) {
    val shape = RoundedCornerShape(50)
    Row(
        modifier = Modifier
            .clip(shape)
            .background(Color(0x99060C14))
            .border(1.dp, StormLine, shape)
            .padding(horizontal = 11.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            Modifier
                .size(6.dp)
                .clip(CircleShape)
                .background(if (live) Color(0xFF62E6A5) else StormMuted)
        )
        Spacer(Modifier.width(7.dp))
        Text(
            text = if (live) "LIVE WEATHER" else "MANUAL",
            color = StormInk,
            fontSize = 10.sp,
            letterSpacing = 1.1.sp,
        )
    }
}

@Composable
fun FreePill() {
    val shape = RoundedCornerShape(50)
    Box(
        Modifier
            .clip(shape)
            .background(Color(0x1A3CC882))
            .border(1.dp, Color(0x593CE6A0), shape)
            .padding(horizontal = 11.dp, vertical = 5.dp)
    ) {
        Text("FREE", color = Color(0xFFBFF0D5), fontSize = 10.sp, letterSpacing = 1.2.sp)
    }
}
