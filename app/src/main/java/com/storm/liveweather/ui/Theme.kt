package com.storm.liveweather.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

val StormBg = Color(0xFF06080C)
val StormPanel = Color(0xFF0E141D)
val StormLine = Color(0xFF22303F)
val StormInk = Color(0xFFEEF3FA)
val StormMuted = Color(0xFF93A4BD)
val StormAccent = Color(0xFF5CC8FF)
val StormWarm = Color(0xFFF2B46B)

@Composable
fun StormTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = darkColorScheme(
            primary = StormAccent,
            onPrimary = Color(0xFF04121C),
            background = StormBg,
            onBackground = StormInk,
            surface = StormPanel,
            onSurface = StormInk,
            outline = StormLine,
        ),
        content = content,
    )
}
