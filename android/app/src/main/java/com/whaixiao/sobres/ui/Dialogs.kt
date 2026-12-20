package com.whaixiao.sobres.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilterChip
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import com.whaixiao.sobres.Envelope
import com.whaixiao.sobres.GROUPS
import com.whaixiao.sobres.Transaction
import com.whaixiao.sobres.money
import com.whaixiao.sobres.todayForInput

/** Diálogo con formulario: el botón de guardar solo se activa cuando el formulario es válido. */
@Composable
private fun FormDialog(
    title: String,
    confirm: String,
    valid: Boolean,
    onDismiss: () -> Unit,
    onConfirm: () -> Unit,
    content: @Composable () -> Unit,
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(title) },
        text = {
            Column(
                Modifier.verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) { content() }
        },
        confirmButton = { TextButton(onClick = onConfirm, enabled = valid) { Text(confirm) } },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancelar") } },
    )
}

@Composable
private fun Field(label: String, value: String, onChange: (String) -> Unit, keyboard: KeyboardType = KeyboardType.Text, placeholder: String? = null) {
    OutlinedTextField(
        value = value,
        onValueChange = onChange,
        label = { Text(label) },
        placeholder = placeholder?.let { { Text(it) } },
        singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = keyboard),
        modifier = Modifier.fillMaxWidth(),
    )
}

/** Opciones como chips: se ven todas de un vistazo y se elige con un toque. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun <T> Choice(options: List<Pair<T, String>>, selected: T, onSelect: (T) -> Unit) {
    FlowRow(
        Modifier.heightIn(max = 260.dp).verticalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        options.forEach { (value, label) ->
            FilterChip(selected = value == selected, onClick = { onSelect(value) }, label = { Text(label) })
        }
    }
}

@Composable
fun ExpenseDialog(envelopes: List<Envelope>, onDismiss: () -> Unit, onSave: (String, String, String, Int) -> Unit) {
    var date by rememberSaveable { mutableStateOf(todayForInput()) }
    var amount by rememberSaveable { mutableStateOf("") }
    var description by rememberSaveable { mutableStateOf("") }
    var envelopeId by rememberSaveable { mutableStateOf(envelopes.firstOrNull()?.id ?: 0) }
    FormDialog(
        "Nuevo gasto", "Guardar",
        valid = amount.isNotBlank() && description.isNotBlank() && envelopeId != 0,
        onDismiss = onDismiss,
        onConfirm = { onSave(date, amount, description, envelopeId) },
    ) {
        Field("Importe (€)", amount, { amount = it }, KeyboardType.Decimal, "12,50")
        Field("Concepto", description, { description = it })
        Field("Fecha", date, { date = it }, placeholder = "dd/mm/aaaa")
        Text("Sobre")
        Choice(envelopes.map { it.id to "${it.name} · ${money(it.balance)}" }, envelopeId) { envelopeId = it }
    }
}

@Composable
fun IncomeDialog(onDismiss: () -> Unit, onSave: (String, String, String) -> Unit) {
    var date by rememberSaveable { mutableStateOf(todayForInput()) }
    var amount by rememberSaveable { mutableStateOf("") }
    var description by rememberSaveable { mutableStateOf("") }
    FormDialog(
        "Nueva paga", "Repartir",
        valid = amount.isNotBlank(),
        onDismiss = onDismiss,
        onConfirm = { onSave(date, amount, description) },
    ) {
        Text("Se reparte entre tus sobres según tus reglas (por defecto 50/30/20).")
        Field("Importe (€)", amount, { amount = it }, KeyboardType.Decimal, "1.500,00")
        Field("Concepto", description, { description = it }, placeholder = "Nómina")
        Field("Fecha", date, { date = it }, placeholder = "dd/mm/aaaa")
    }
}

@Composable
fun EnvelopeDialog(onDismiss: () -> Unit, onSave: (String, String, Int) -> Unit) {
    var name by rememberSaveable { mutableStateOf("") }
    var group by rememberSaveable { mutableStateOf("variable") }
    var weight by rememberSaveable { mutableStateOf("1") }
    val weightValue = weight.toIntOrNull()
    FormDialog(
        "Nuevo sobre", "Crear",
        valid = name.isNotBlank() && weightValue != null && weightValue > 0,
        onDismiss = onDismiss,
        onConfirm = { onSave(name.trim(), group, weightValue!!) },
    ) {
        Field("Nombre", name, { name = it })
        Text("Grupo")
        Choice(GROUPS.entries.map { it.key to it.value }, group) { group = it }
        Field("Peso dentro de su grupo", weight, { weight = it.filter(Char::isDigit) }, KeyboardType.Number)
    }
}

@Composable
fun PasswordDialog(onDismiss: () -> Unit, onSave: (String, String) -> Unit) {
    var current by rememberSaveable { mutableStateOf("") }
    var next by rememberSaveable { mutableStateOf("") }
    FormDialog(
        "Cambiar contraseña", "Guardar",
        valid = current.isNotEmpty() && next.length >= 8,
        onDismiss = onDismiss,
        onConfirm = { onSave(current, next) },
    ) {
        PasswordField("Contraseña actual", current) { current = it }
        PasswordField("Contraseña nueva (mínimo 8)", next) { next = it }
    }
}

@Composable
private fun PasswordField(label: String, value: String, onChange: (String) -> Unit) {
    OutlinedTextField(
        value = value,
        onValueChange = onChange,
        label = { Text(label) },
        singleLine = true,
        visualTransformation = PasswordVisualTransformation(),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
        modifier = Modifier.fillMaxWidth(),
    )
}

@Composable
fun AssignDialog(tx: Transaction, envelopes: List<Envelope>, onDismiss: () -> Unit, onSave: (Int?) -> Unit) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(tx.description) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                Text("${money(tx.amount)} · ¿a qué sobre va?", Modifier.padding(bottom = 8.dp))
                Choice<Int?>(envelopes.map { it.id to it.name } + (null to "Sin sobre"), tx.envelopeId) { onSave(it) }
            }
        },
        confirmButton = {},
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancelar") } },
    )
}
