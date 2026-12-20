package com.whaixiao.sobres.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

val Green = Color(0xFF1F6F4A)
val Risk = Color(0xFFB4441F)
val GroupColors = mapOf(
    "fixed" to Color(0xFF3A5A8C),
    "variable" to Color(0xFF9A5F0C),
    "savings" to Green,
)

private val Light = lightColorScheme(
    primary = Green,
    onPrimary = Color.White,
    primaryContainer = Color(0xFFD5EBDD),
    onPrimaryContainer = Color(0xFF0B3B25),
    secondaryContainer = Color(0xFFE4EDE7),
    background = Color(0xFFF7F5F0),
    surface = Color(0xFFF7F5F0),
    surfaceContainerLow = Color.White,
    surfaceContainer = Color(0xFFEFEDE6),
    surfaceVariant = Color(0xFFE3E6DF),
    error = Risk,
)

private val Dark = darkColorScheme(
    primary = Color(0xFF8CC7A8),
    onPrimary = Color(0xFF0B3B25),
    primaryContainer = Color(0xFF1E4A34),
    onPrimaryContainer = Color(0xFFD5EBDD),
    background = Color(0xFF121512),
    surface = Color(0xFF121512),
    surfaceContainerLow = Color(0xFF1B1F1B),
    surfaceContainer = Color(0xFF232823),
    error = Color(0xFFFF8A65),
)

private val Base = Typography()
private val AppTypography = Typography(
    headlineLarge = Base.headlineLarge.copy(fontWeight = FontWeight.Bold, letterSpacing = (-0.5).sp),
    headlineMedium = Base.headlineMedium.copy(fontWeight = FontWeight.Bold, letterSpacing = (-0.3).sp),
    titleLarge = Base.titleLarge.copy(fontWeight = FontWeight.SemiBold),
    titleMedium = Base.titleMedium.copy(fontWeight = FontWeight.SemiBold),
    labelLarge = Base.labelLarge.copy(fontWeight = FontWeight.SemiBold),
)

private val AppShapes = Shapes(
    small = RoundedCornerShape(10.dp),
    medium = RoundedCornerShape(16.dp),
    large = RoundedCornerShape(24.dp),
)

@Composable
fun SobresTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = if (isSystemInDarkTheme()) Dark else Light,
        typography = AppTypography,
        shapes = AppShapes,
        content = content,
    )
}
