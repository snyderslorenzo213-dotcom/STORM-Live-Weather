package com.storm.liveweather.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Slider
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.storm.liveweather.data.Quality
import com.storm.liveweather.data.SoundBus

/** Ultra / Balanced / Battery — frame rate and particle density, never upscaling. */
@Composable
fun QualityPanel(state: StormState) {
    Column(verticalArrangement = Arrangement.spacedBy(9.dp)) {
        SectionLabel("Performance & battery")
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Quality.values().forEach { quality ->
                StormChip(
                    label = quality.label,
                    selected = state.quality == quality,
                ) { state.chooseQuality(quality) }
            }
        }
        Text(
            state.quality.description,
            color = StormMuted,
            fontSize = 11.5.sp,
            lineHeight = 16.sp,
        )
    }
}

/**
 * Weather-matched ambience with a master mute, per-source toggles and volumes,
 * plus a manual preview for every source.
 */
@Composable
fun AmbientSoundPanel(state: StormState) {
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        SectionLabel("Ambient sound")
        StormSwitchRow(
            title = "Weather ambience",
            subtitle = "Synthesised on the phone and matched to the scene. Plays in the STORM preview — Android live wallpapers cannot play audio.",
            checked = !state.soundMuted,
            onCheckedChange = { on -> state.updateSoundMuted(!on) },
        )

        SoundBus.values().forEach { bus ->
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f).padding(end = 10.dp)) {
                        Text(
                            bus.label,
                            color = StormInk,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Medium,
                        )
                        Text(bus.hint, color = StormMuted, fontSize = 11.sp, lineHeight = 15.sp)
                    }
                    StormChip("Preview", selected = false) { state.previewSound(bus.id) }
                    Spacer(Modifier.width(8.dp))
                    Switch(
                        checked = state.soundEnabled[bus.id] ?: true,
                        onCheckedChange = { on -> state.setSoundEnabled(bus.id, on) },
                    )
                }
                Slider(
                    value = state.soundVolume[bus.id] ?: 0.5f,
                    onValueChange = { value -> state.setSoundVolume(bus.id, value) },
                    valueRange = 0f..1f,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }

        Text("Master volume", color = StormMuted, fontSize = 11.5.sp)
        Slider(
            value = state.soundMaster,
            onValueChange = { value -> state.updateSoundMaster(value) },
            valueRange = 0f..1f,
            modifier = Modifier.fillMaxWidth(),
        )
    }
}
