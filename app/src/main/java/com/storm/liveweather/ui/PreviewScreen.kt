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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.LifecycleOwner
import com.storm.liveweather.WallpaperController
import com.storm.liveweather.data.Mood
import com.storm.liveweather.data.StormPrefs

@Composable
fun PreviewScreen(state: StormState, onBack: () -> Unit) {
    val context = LocalContext.current
    var applied by remember { mutableStateOf(WallpaperController.isApplied(context)) }
    val lifecycleOwner = context as? LifecycleOwner

    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) applied = WallpaperController.isApplied(context)
        }
        lifecycleOwner?.lifecycle?.addObserver(observer)
        onDispose { lifecycleOwner?.lifecycle?.removeObserver(observer) }
    }

    Column(Modifier.fillMaxSize().background(Color.Black)) {
        Box(Modifier.weight(1f).fillMaxWidth()) {
            SceneCanvas(
                location = state.location,
                mood = state.mood,
                time = state.time,
                battery = state.battery,
                modifier = Modifier.fillMaxSize(),
                fps = state.quality.fps,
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

            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    Modifier
                        .size(8.dp)
                        .clip(CircleShape)
                        .background(if (applied) Color(0xFF62E6A5) else Color(0xFFF2B46B))
                )
                Spacer(Modifier.width(8.dp))
                Text(
                    text = if (applied) {
                        "STORM is your live wallpaper"
                    } else {
                        "Preview only — not applied to your home screen yet"
                    },
                    color = if (applied) Color(0xFFBFF0D5) else Color(0xFFFFE6C4),
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Medium,
                )
            }

            QualityPanel(state)

            AmbientSoundPanel(state)

            Text(
                "Android opens its own preview first; nothing changes until you tap Set wallpaper there. Live wallpapers run on the home screen — the lock screen gets a matching still frame on Android 7+.",
                color = StormMuted,
                fontSize = 11.sp,
                lineHeight = 15.sp,
            )
        }
    }
}
