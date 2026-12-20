package com.whaixiao.sobres

import java.math.BigDecimal
import java.text.NumberFormat
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale

private val spanish: Locale = Locale.forLanguageTag("es-ES")
private val euros: NumberFormat = NumberFormat.getCurrencyInstance(spanish)
private val dayMonth: DateTimeFormatter = DateTimeFormatter.ofPattern("d MMM", spanish)
private val dayMonthYear: DateTimeFormatter = DateTimeFormatter.ofPattern("dd/MM/yyyy")

/** 123456 céntimos → "1.234,56 €". BigDecimal con escala 2: sin pasar por Double. */
fun money(cents: Int): String = euros.format(BigDecimal.valueOf(cents.toLong(), 2))

/** "2026-12-24" → "24 dic". */
fun shortDate(iso: String): String = LocalDate.parse(iso).format(dayMonth).removeSuffix(".")

/** Fecha de hoy en el formato que se escribe en los formularios (el servidor acepta dd/mm/aaaa). */
fun todayForInput(): String = LocalDate.now().format(dayMonthYear)

val GROUPS = linkedMapOf("fixed" to "Fijos", "variable" to "Variables", "savings" to "Ahorro")
