package com.whaixiao.sobres.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

// Mismos colores que la web.
val Green = Color(0xFF2F6B4F)
val Risk = Color(0xFFB4441F)
val GroupColors = mapOf(
    "fixed" to Color(0xFF3A5A8C),
    "variable" to Color(0xFF8A5A12),
    "savings" to Green,
)

private val Light = lightColorScheme(
    primary = Green,
    onPrimary = Color.White,
    secondaryContainer = Color(0xFFDCEBE2),
    background = Color(0xFFF6F4EF),
    surface = Color(0xFFF6F4EF),
    surfaceContainerLow = Color.White,
    error = Risk,
)

private val Dark = darkColorScheme(
    primary = Color(0xFF8CC7A8),
    error = Color(0xFFFF8A65),
)

@Composable
fun SobresTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = if (isSystemInDarkTheme()) Dark else Light, content = content)
}
