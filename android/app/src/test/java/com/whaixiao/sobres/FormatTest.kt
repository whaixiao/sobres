package com.whaixiao.sobres

import org.junit.Assert.assertEquals
import org.junit.Test

class FormatTest {
    // El formato usa espacios no separables: se normalizan para comparar.
    private fun plain(s: String) = s.replace('\u00a0', ' ').replace('\u202f', ' ')

    @Test
    fun `los céntimos se muestran como euros exactos`() {
        assertEquals("123,45 €", plain(money(12345)))
        assertEquals("0,01 €", plain(money(1)))
        assertEquals("12.345,67 €", plain(money(1234567)))
        assertEquals("-5,00 €", plain(money(-500)))
        // Con Double, 0.1 + 0.2 daría 0,30000000000000004: con céntimos enteros no hay error posible.
        assertEquals("0,30 €", plain(money(10 + 20)))
    }

    @Test
    fun `las fechas ISO se muestran en corto`() {
        assertEquals("24 dic", shortDate("2026-12-24"))
        assertEquals("1 mar", shortDate("2026-03-01"))
    }
}
