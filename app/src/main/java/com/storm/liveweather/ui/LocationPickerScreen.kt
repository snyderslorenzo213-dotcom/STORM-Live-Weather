package com.storm.liveweather.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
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
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items as gridItems
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.storm.liveweather.data.Mood
import com.storm.liveweather.data.StormLocation
import com.storm.liveweather.data.TimeMode

@Composable
fun LocationPickerScreen(state: StormState, onBack: () -> Unit) {
    var query by remember { mutableStateOf("") }
    var filter by remember { mutableStateOf("all") }

    val shown = state.locations.filter { location ->
        val matchesCollection = filter == "all" || location.collection == filter
        val matchesQuery = query.isBlank() ||
            "${location.name} ${location.province}".contains(query.trim(), ignoreCase = true)
        matchesCollection && matchesQuery
    }

    Column(Modifier.fillMaxSize().background(StormBg)) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 14.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            BackButton(onBack)
            Spacer(Modifier.width(12.dp))
            Column {
                Text("Locations", color = StormInk, fontSize = 20.sp, fontWeight = FontWeight.SemiBold)
                Text(
                    "${state.locations.size} South African scenes",
                    color = StormMuted,
                    fontSize = 11.sp,
                )
            }
        }

        SearchField(query) { query = it }

        LazyRow(
            modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp),
            horizontalArrangement = Arrangement.spacedBy(7.dp),
        ) {
            item {
                StormChip("All", filter == "all") { filter = "all" }
            }
            items(state.collections) { collection ->
                StormChip(collection.name, filter == collection.id) { filter = collection.id }
            }
        }

        LazyVerticalGrid(
            columns = GridCells.Fixed(2),
            modifier = Modifier.weight(1f),
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 2.dp, bottom = 24.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            gridItems(shown, key = { it.id }) { location ->
                LocationCard(
                    location = location,
                    selected = location.id == state.locationId,
                ) {
                    state.chooseLocation(location.id)
                    onBack()
                }
            }
        }
    }
}

@Composable
private fun LocationCard(location: StormLocation, selected: Boolean, onClick: () -> Unit) {
    val shape = RoundedCornerShape(14.dp)
    Column(
        modifier = Modifier
            .clip(shape)
            .background(StormPanel)
            .border(1.dp, if (selected) StormAccent else StormLine, shape)
            .clickable { onClick() }
    ) {
        SceneCanvas(
            location = location,
            mood = Mood.CLEAR,
            time = thumbnailTime(location),
            battery = true,
            modifier = Modifier.fillMaxWidth().aspectRatio(16f / 9f),
            animate = false,
        )
        Column(Modifier.padding(horizontal = 10.dp, vertical = 9.dp)) {
            Text(
                text = location.name,
                color = StormInk,
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                text = location.province,
                color = StormMuted,
                fontSize = 10.5.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

private fun thumbnailTime(location: StormLocation): TimeMode =
    if (location.collection == "township" || location.collection == "karoo") TimeMode.DUSK else TimeMode.DAY

@Composable
fun BackButton(onClick: () -> Unit) {
    Box(
        modifier = Modifier
            .size(38.dp)
            .clip(CircleShape)
            .background(Color(0x33000000))
            .border(1.dp, StormLine, CircleShape)
            .clickable { onClick() },
        contentAlignment = Alignment.Center,
    ) {
        Text("←", color = StormInk, fontSize = 17.sp)
    }
}

@Composable
private fun SearchField(value: String, onValueChange: (String) -> Unit) {
    BasicTextField(
        value = value,
        onValueChange = onValueChange,
        singleLine = true,
        textStyle = TextStyle(color = StormInk, fontSize = 14.sp),
        cursorBrush = SolidColor(StormAccent),
        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
        decorationBox = { innerTextField ->
            Box(
                Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .background(StormPanel)
                    .border(1.dp, StormLine, RoundedCornerShape(12.dp))
                    .padding(horizontal = 14.dp, vertical = 12.dp)
            ) {
                if (value.isEmpty()) {
                    Text("Search a town or province…", color = StormMuted, fontSize = 14.sp)
                }
                innerTextField()
            }
        },
    )
}
