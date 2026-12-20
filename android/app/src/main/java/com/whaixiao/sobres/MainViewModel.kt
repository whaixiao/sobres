package com.whaixiao.sobres

import android.app.Application
import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.edit
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.launch
import java.io.IOException

class MainViewModel(app: Application) : AndroidViewModel(app) {
    // shortcut: token en SharedPreferences privadas (sandbox de la app, excluidas de copias); si se quiere
    // protección frente a móviles rooteados, cifrarlo con una clave del Android Keystore.
    private val prefs = app.getSharedPreferences("sesion", Context.MODE_PRIVATE)
    private val api = Api(BuildConfig.API_URL) { prefs.getString("token", null) }

    var email by mutableStateOf(prefs.getString("email", null))
        private set
    var summary by mutableStateOf<Summary?>(null)
        private set
    var busy by mutableStateOf(false)
        private set
    /** Mensaje para el usuario (resultado o error); la pantalla lo muestra y lo borra. */
    var message by mutableStateOf<String?>(null)
    /** true si el mensaje es un error (se pinta en rojo); false si es un aviso normal. */
    var messageIsError by mutableStateOf(false)

    init {
        if (email != null) refresh()
    }

    /** Ejecuta una acción contra la API, muestra su resultado o error y recarga los datos. */
    private fun run(reload: Boolean = true, action: suspend () -> String?) {
        viewModelScope.launch {
            busy = true
            try {
                message = action()
                messageIsError = false
                if (reload && email != null) summary = api.summary()
            } catch (e: ApiException) {
                if (e.status == 401 && email != null) clearSession() // sesión caducada o cerrada
                message = e.message
                messageIsError = true
            } catch (e: IOException) {
                message = "No se puede conectar con el servidor"
                messageIsError = true
            } finally {
                busy = false
            }
        }
    }

    private fun clearSession() {
        prefs.edit { clear() }
        email = null
        summary = null
    }

    fun login(email: String, password: String, register: Boolean) = run(reload = false) {
        val result = api.login(email, password, register)
        prefs.edit {
            putString("token", result.token)
            putString("email", result.email)
        }
        this.email = result.email
        summary = api.summary()
        null
    }

    fun forgotPassword(email: String) = run(reload = false) {
        api.forgotPassword(email)
        "Si hay una cuenta con ese email, te hemos enviado un enlace para elegir una contraseña nueva."
    }

    fun changePassword(current: String, next: String) = run(reload = false) {
        api.changePassword(current, next)
        "Contraseña cambiada. Se han cerrado tus otras sesiones."
    }

    fun logout() = run(reload = false) {
        runCatching { api.logout() } // aunque falle la red, la sesión se borra del móvil
        clearSession()
        null
    }

    fun refresh() = run { null }

    fun createExampleEnvelopes() = run {
        listOf("Alquiler" to "fixed", "Comida" to "variable", "Ocio" to "variable", "Ahorro" to "savings")
            .forEach { (name, group) -> api.createEnvelope(name, group, 1) }
        "Sobres creados"
    }

    fun createEnvelope(name: String, group: String, weight: Int) = run {
        api.createEnvelope(name, group, weight)
        "Sobre «$name» creado"
    }

    fun deleteEnvelope(envelope: Envelope) = run {
        api.deleteEnvelope(envelope.id)
        "Sobre «${envelope.name}» borrado"
    }

    fun addIncome(date: String, amount: String, description: String) = run {
        val result = api.addIncome(date, amount, description)
        val names = summary?.envelopes?.associate { it.id to it.name }.orEmpty()
        "Repartidos ${money(result.amount)}: " +
            result.allocation.joinToString(" · ") { "${names[it.envelopeId]} ${money(it.amount)}" }
    }

    fun addExpense(date: String, amount: String, description: String, envelopeId: Int) = run {
        api.addExpense(date, amount, description, envelopeId)
        "Gasto guardado"
    }

    fun assign(transaction: Transaction, envelopeId: Int?) = run {
        api.assign(transaction.id, envelopeId)
        null
    }

    fun importCsv(csv: String) = run {
        val r = api.importCsv(csv)
        (listOf(
            "Importados ${r.imported}",
            "duplicados ${r.duplicates}",
            "sin sobre ${r.uncategorized}",
            "ingresos omitidos ${r.skippedIncomes}",
        ) + r.errors).joinToString(" · ")
    }
}
