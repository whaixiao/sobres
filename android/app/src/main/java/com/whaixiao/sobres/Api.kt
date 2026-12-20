package com.whaixiao.sobres

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import java.util.concurrent.TimeUnit

// Modelos de la API. Los importes llegan en céntimos (Int): la app nunca hace cuentas con decimales.

@Serializable data class Period(val start: String, val end: String)

@Serializable
data class Envelope(
    val id: Int,
    val name: String,
    val group: String,
    val weight: Int,
    val balance: Int,
    val spentInPeriod: Int,
    val dailyAllowance: Int,
    val runOutDate: String? = null,
    val atRisk: Boolean,
)

@Serializable data class Upcoming(val description: String, val amount: Int, val nextDate: String)

@Serializable
data class Transaction(
    val id: Int,
    val date: String,
    val amount: Int,
    val description: String,
    val envelopeId: Int? = null,
)

@Serializable
data class Summary(
    val today: String,
    val period: Period,
    val envelopes: List<Envelope>,
    val upcoming: List<Upcoming>,
    val transactions: List<Transaction>,
)

@Serializable data class Allocation(val envelopeId: Int, val amount: Int)
@Serializable data class IncomeResult(val amount: Int, val allocation: List<Allocation>)

@Serializable
data class ImportResult(
    val imported: Int,
    val duplicates: Int,
    val uncategorized: Int,
    val skippedIncomes: Int,
    val errors: List<String>,
)

@Serializable data class AuthResult(val email: String, val token: String? = null)

@Serializable private data class Credentials(val email: String, val password: String, val client: String = "app")
@Serializable private data class Forgot(val email: String)
@Serializable private data class ChangePassword(val current: String, val next: String)
@Serializable private data class NewEnvelope(val name: String, val group: String, val weight: Int)
@Serializable private data class NewIncome(val date: String, val amount: String, val description: String)
@Serializable private data class NewExpense(val date: String, val amount: String, val description: String, val envelopeId: Int)
@Serializable private data class Assign(val envelopeId: Int?)
@Serializable private data class ErrorBody(val error: String)

class ApiException(val status: Int, message: String) : Exception(message)

/**
 * Cliente de la API de Sobres. La sesión viaja como `Authorization: Bearer <token>`.
 * Los importes se envían como texto ("12,50"): solo el servidor los convierte a céntimos.
 */
class Api(private val baseUrl: String, private val token: () -> String?) {
    private val json = Json {
        ignoreUnknownKeys = true
        explicitNulls = true
        encodeDefaults = true
    }

    // El plan gratuito de Render tarda ~50 s en despertar: timeout generoso.
    private val http = OkHttpClient.Builder().callTimeout(90, TimeUnit.SECONDS).build()

    private val jsonType = "application/json".toMediaType()
    private val csvType = "text/csv".toMediaType()

    private suspend fun send(method: String, path: String, body: RequestBody? = null): String =
        withContext(Dispatchers.IO) {
            val request = Request.Builder()
                .url(baseUrl.trimEnd('/') + "/api" + path)
                .method(method, body)
                .apply { token()?.let { header("Authorization", "Bearer $it") } }
                .build()
            http.newCall(request).execute().use { res ->
                val text = res.body.string()
                if (!res.isSuccessful) {
                    val message = runCatching { json.decodeFromString<ErrorBody>(text).error }.getOrNull()
                    throw ApiException(res.code, message ?: "Error ${res.code}")
                }
                text
            }
        }

    private inline fun <reified T> body(value: T) = json.encodeToString(value).toRequestBody(jsonType)

    suspend fun login(email: String, password: String, register: Boolean): AuthResult {
        val path = if (register) "/auth/register" else "/auth/login"
        return json.decodeFromString(send("POST", path, body(Credentials(email.trim(), password))))
    }

    suspend fun forgotPassword(email: String) {
        send("POST", "/auth/forgot", body(Forgot(email.trim())))
    }

    suspend fun changePassword(current: String, next: String) {
        send("POST", "/auth/change-password", body(ChangePassword(current, next)))
    }

    suspend fun logout() {
        send("POST", "/auth/logout", body(emptyMap<String, String>()))
    }

    suspend fun summary(): Summary = json.decodeFromString(send("GET", "/summary"))

    suspend fun createEnvelope(name: String, group: String, weight: Int) {
        send("POST", "/envelopes", body(NewEnvelope(name, group, weight)))
    }

    suspend fun deleteEnvelope(id: Int) {
        send("DELETE", "/envelopes/$id")
    }

    suspend fun addIncome(date: String, amount: String, description: String): IncomeResult =
        json.decodeFromString(send("POST", "/incomes", body(NewIncome(date, amount, description))))

    suspend fun addExpense(date: String, amount: String, description: String, envelopeId: Int) {
        send("POST", "/transactions", body(NewExpense(date, amount, description, envelopeId)))
    }

    suspend fun assign(transactionId: Int, envelopeId: Int?) {
        send("PATCH", "/transactions/$transactionId", body(Assign(envelopeId)))
    }

    suspend fun importCsv(csv: String): ImportResult =
        json.decodeFromString(send("POST", "/import", csv.toRequestBody(csvType)))
}
