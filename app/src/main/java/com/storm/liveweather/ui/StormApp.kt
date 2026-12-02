package com.storm.liveweather.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.LifecycleOwner

private enum class Screen { HOME, LOCATIONS, PREVIEW }

@Composable
fun StormApp() {
    val context = LocalContext.current
    val state = remember { StormState(context) }
    val scope = rememberCoroutineScope()
    var screen by remember { mutableStateOf(Screen.HOME) }

    LaunchedEffect(Unit) { state.refresh(scope) }
    LaunchedEffect(state.locationId, state.mode) { state.refresh(scope) }
    LaunchedEffect(state.mood, state.time, state.weather) { state.syncSound() }

    val lifecycleOwner = context as? LifecycleOwner
    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_RESUME -> state.startSound()
                Lifecycle.Event.ON_PAUSE -> state.stopSound()
                else -> Unit
            }
        }
        lifecycleOwner?.lifecycle?.addObserver(observer)
        onDispose {
            lifecycleOwner?.lifecycle?.removeObserver(observer)
            state.stopSound()
        }
    }

    BackHandler(enabled = screen != Screen.HOME) { screen = Screen.HOME }

    Box(Modifier.fillMaxSize().background(StormBg).systemBarsPadding()) {
        when (screen) {
            Screen.HOME -> HomeScreen(
                state = state,
                onOpenLocations = { screen = Screen.LOCATIONS },
                onOpenPreview = { screen = Screen.PREVIEW },
            )
            Screen.LOCATIONS -> LocationPickerScreen(state = state, onBack = { screen = Screen.HOME })
            Screen.PREVIEW -> PreviewScreen(state = state, onBack = { screen = Screen.HOME })
        }
    }
}
