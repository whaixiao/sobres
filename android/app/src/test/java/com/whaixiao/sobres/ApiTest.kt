package com.whaixiao.sobres

import kotlinx.coroutines.test.runTest
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test

/** Comprueba el cliente contra un servidor HTTP falso con respuestas como las de la API real. */
class ApiTest {
    private val server = MockWebServer()
    private var token: String? = null
    private lateinit var api: Api

    @Before
    fun setUp() {
        server.start()
        api = Api(server.url("/").toString()) { token }
    }

    @After
    fun tearDown() = server.close()

    private fun reply(code: Int, body: String) =
        server.enqueue(MockResponse.Builder().code(code).body(body).build())

    @Test
    fun `login pide token de app y lo devuelve`() = runTest {
        reply(200, """{"email":"ana@example.com","token":"abc"}""")
        val result = api.login(" ana@example.com ", "secreta-123", register = false)
        assertEquals("abc", result.token)

        val request = server.takeRequest()
        assertEquals("/api/auth/login", request.url.encodedPath)
        val body = request.body!!.utf8()
        assertTrue(body.contains(""""client":"app""""))
        assertTrue(body.contains(""""email":"ana@example.com"""")) // sin espacios
        assertNull(request.headers["Authorization"]) // aún no hay sesión
    }

    @Test
    fun `envía el token Bearer y lee el resumen`() = runTest {
        token = "mi-token"
        reply(
            200,
            """
            {"today":"2026-12-20","period":{"start":"2026-12-01","end":"2026-12-31"},
             "rules":{"fixed":5000,"variable":3000,"savings":2000},
             "envelopes":[{"id":3,"name":"Ocio","group":"variable","weight":1,"balance":5162,
               "spentInPeriod":14740,"dailyAllowance":430,"runOutDate":"2026-12-27","atRisk":true},
              {"id":4,"name":"Ahorro","group":"savings","weight":1,"balance":30000,
               "spentInPeriod":0,"dailyAllowance":2500,"runOutDate":null,"atRisk":false}],
             "upcoming":[{"date":"2026-11-24","amount":1299,"description":"NETFLIX.COM","envelopeId":3,
               "nextDate":"2026-12-24","occurrences":2}],
             "transactions":[{"id":7,"date":"2026-12-18","amount":2790,"description":"AMAZON","envelopeId":null}],
             "keywordRules":[]}
            """.trimIndent(),
        )
        val summary = api.summary()
        assertEquals("Bearer mi-token", server.takeRequest().headers["Authorization"])
        assertEquals("2026-12-27", summary.envelopes[0].runOutDate)
        assertNull(summary.envelopes[1].runOutDate)
        assertNull(summary.transactions[0].envelopeId)
        assertEquals(1299, summary.upcoming[0].amount)
    }

    @Test
    fun `los importes se envían como texto y quitar el sobre envía null`() = runTest {
        reply(201, """{"amount":150000,"allocation":[{"envelopeId":1,"amount":150000}]}""")
        api.addIncome("01/12/2026", "1.500,00", "Nómina")
        assertTrue(server.takeRequest().body!!.utf8().contains(""""amount":"1.500,00""""))

        reply(204, "")
        api.assign(7, null)
        val patch = server.takeRequest()
        assertEquals("PATCH", patch.method)
        assertEquals("""{"envelopeId":null}""", patch.body!!.utf8())
    }

    @Test
    fun `los errores de la API llegan con su mensaje y código`() = runTest {
        reply(401, """{"error":"Email o contraseña incorrectos"}""")
        try {
            api.login("a@b.com", "mala-clave", register = false)
            fail("debía lanzar ApiException")
        } catch (e: ApiException) {
            assertEquals(401, e.status)
            assertEquals("Email o contraseña incorrectos", e.message)
        }
    }

    @Test
    fun `el CSV se envía tal cual como text-csv`() = runTest {
        reply(200, """{"imported":1,"duplicates":0,"uncategorized":0,"skippedIncomes":0,"errors":[]}""")
        val result = api.importCsv("Fecha;Concepto;Importe\n03/03/2026;MERCADONA;-45,30\n")
        val request = server.takeRequest()
        assertTrue(request.headers["Content-Type"]!!.startsWith("text/csv"))
        assertEquals(1, result.imported)
    }
}
