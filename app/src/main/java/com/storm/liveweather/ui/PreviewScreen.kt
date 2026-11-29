package com.storm.liveweather.ui

import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.storm.liveweather.WallpaperController
import com.storm.liveweather.data.Mood
import com.storm.liveweather.data.StormPrefs

@Composable
fun PreviewScreen(state: StormState, onBack: () -> Unit) {
    val context = LocalContext.current

    Column(Modifier.fillMaxSize().background(Color.Black)) {
        Box(Modifier.weight(1f).fillMaxWidth()) {
            SceneCanvas(
                location = state.location,
                mood = state.mood,
                time = state.time,
                battery = state.battery,
                modifier = Modifier.fillMaxSize(),
            )
            Box(
                Modifier.fillMaxSize().background(
                    Brush.verticalGradient(
                        0f to Color(0x66000000),
                        0.3f to Color.Transparent,
                        0.65f to Color.Transparent,
                        1f to Color(0xCC000000),
                    )
                )
            )
            Row(
                modifier = Modifier.fillMaxWidth().padding(16.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                BackButton(onBack)
                Spacer(Modifier.weight(1f))
                LiveBadge(state.isLive)
            }
            Column(Modifier.align(Alignment.BottomStart).padding(20.dp)) {
                Text(
                    text = state.location.name,
                    color = StormInk,
                    fontSize = 26.sp,
                    fontWeight = FontWeight.SemiBold,
                )
                Text(
                    text = "${state.location.province} · ${state.mood.label}",
                    color = StormInk.copy(alpha = 0.8f),
                    fontSize = 12.sp,
                )
            }
        }

        Column(
            modifier = Modifier.fillMaxWidth().background(StormPanel).padding(18.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                StormChip("Auto live weather", state.isAuto) {
                    state.chooseMode(StormPrefs.MODE_AUTO)
                }
                StormChip("Manual", !state.isAuto) {
                    state.chooseMode(StormPrefs.MODE_MANUAL)
                }
            }

            LazyRow(horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                items(Mood.values().toList()) { mood ->
                    StormChip(
                        label = mood.label,
                        selected = state.mood == mood && !state.isAuto,
                        enabled = !state.isAuto,
                    ) { state.chooseMood(mood.id) }
                }
            }

            StormButton("Set as home screen wallpaper") {
                if (!WallpaperController.openLivePreview(context)) {
                    Toast.makeText(context, "Could not open the wallpaper picker.", Toast.LENGTH_SHORT).show()
                }
            }

            if (WallpaperController.supportsLockScreenStill()) {
                StormButton("Set lock screen still frame", primary = false) {
                    val ok = WallpaperController.setLockScreenStill(
                        context,
                        state.location,
                        state.mood,
                        state.time,
                    )
                    Toast.makeText(
                        context,
                        if (ok) "Lock screen updated" else "This device does not allow a lock screen image",
                        Toast.LENGTH_SHORT,
                    ).show()
                }
            }

            StormSwitchRow(
                title = "Battery saving",
                subtitle = "30 fps and a lighter scene, for long days off the charger.",
                checked = state.battery,
                onCheckedChange = state::setBatterySaver,
            )

            Text(
                "Android shows its own preview before a live wallpaper is applied — nothing changes until you confirm. Live weather drives the scene in auto mode.",
                color = StormMuted,
                fontSize = 11.sp,
                lineHeight = 15.sp,
            )
        }
    }
}
