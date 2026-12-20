package com.whaixiao.sobres.ui

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.background
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.whaixiao.sobres.Envelope
import com.whaixiao.sobres.GROUPS
import com.whaixiao.sobres.MainViewModel
import com.whaixiao.sobres.Summary
import com.whaixiao.sobres.Transaction
import com.whaixiao.sobres.money
import com.whaixiao.sobres.shortDate

private enum class Dialog { Expense, Income, Envelope, Password }

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun BudgetScreen(vm: MainViewModel) {
    val snackbar = remember { SnackbarHostState() }
    var dialog by remember { mutableStateOf<Dialog?>(null) }
    var assigning by remember { mutableStateOf<Transaction?>(null) }
    var deleting by remember { mutableStateOf<Envelope?>(null) }
    var menu by remember { mutableStateOf(false) }
    val context = LocalContext.current

    // Selector de archivos del sistema: el CSV no necesita permisos de almacenamiento.
    val pickCsv = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        uri ?: return@rememberLauncherForActivityResult
        val text = context.contentResolver.openInputStream(uri)?.use { it.readBytes().decodeToString() }
        if (text != null) vm.importCsv(text)
    }

    LaunchedEffect(vm.message) {
        vm.message?.let {
            snackbar.showSnackbar(it)
            vm.message = null
        }
    }

    val data = vm.summary
    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Sobres", style = MaterialTheme.typography.titleLarge) },
                actions = {
                    TextButton(onClick = { menu = true }) { Text("Más") }
                    DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                        DropdownMenuItem(text = { Text("Importar CSV del banco") }, onClick = {
                            menu = false
                            pickCsv.launch(arrayOf("text/*", "application/vnd.ms-excel", "*/*"))
                        })
                        DropdownMenuItem(text = { Text("Nuevo sobre") }, onClick = {
                            menu = false
                            dialog = Dialog.Envelope
                        })
                        DropdownMenuItem(text = { Text("Cambiar contraseña") }, onClick = {
                            menu = false
                            dialog = Dialog.Password
                        })
                        DropdownMenuItem(text = { Text("Cerrar sesión") }, onClick = {
                            menu = false
                            vm.logout()
                        })
                    }
                },
            )
        },
        bottomBar = {
            if (data != null && data.envelopes.isNotEmpty()) {
                Surface(tonalElevation = 3.dp) {
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .padding(PaddingValues(16.dp, 10.dp))
                            .navigationBarsPadding(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Button(onClick = { dialog = Dialog.Expense }, Modifier.weight(2f).height(52.dp)) {
                            Text("Añadir gasto")
                        }
                        FilledTonalButton(onClick = { dialog = Dialog.Income }, Modifier.weight(1.4f).height(52.dp)) {
                            Text("Recibir paga")
                        }
                    }
                }
            }
        },
        snackbarHost = { SnackbarHost(snackbar) },
    ) { padding ->
        PullToRefreshBox(
            isRefreshing = vm.busy,
            onRefresh = vm::refresh,
            modifier = Modifier
                .fillMaxSize()
                .padding(padding),
        ) {
            if (data == null) {
                // Mientras carga (o si falló la red) se puede tirar hacia abajo para reintentar.
                LazyColumn(Modifier.fillMaxSize()) {
                    item {
                        Text(
                            if (vm.busy) "Cargando…" else "No se pudo cargar. Desliza hacia abajo para reintentar.",
                            Modifier.padding(24.dp),
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            } else {
                Content(data, onAssign = { assigning = it }, onDelete = { deleting = it }, vm, onNewEnvelope = {
                    dialog = Dialog.Envelope
                })
            }
        }
    }

    val envelopes = data?.envelopes.orEmpty()
    when (dialog) {
        Dialog.Expense -> ExpenseDialog(envelopes, onDismiss = { dialog = null }) { date, amount, description, envelopeId ->
            vm.addExpense(date, amount, description, envelopeId)
            dialog = null
        }
        Dialog.Income -> IncomeDialog(onDismiss = { dialog = null }) { date, amount, description ->
            vm.addIncome(date, amount, description)
            dialog = null
        }
        Dialog.Envelope -> EnvelopeDialog(onDismiss = { dialog = null }) { name, group, weight ->
            vm.createEnvelope(name, group, weight)
            dialog = null
        }
        Dialog.Password -> PasswordDialog(onDismiss = { dialog = null }) { current, next ->
            vm.changePassword(current, next)
            dialog = null
        }
        null -> {}
    }
    assigning?.let { tx ->
        AssignDialog(tx, envelopes, onDismiss = { assigning = null }) { envelopeId ->
            vm.assign(tx, envelopeId)
            assigning = null
        }
    }
    deleting?.let { envelope ->
        AlertDialog(
            onDismissRequest = { deleting = null },
            title = { Text("¿Borrar «${envelope.name}»?") },
            text = { Text("Sus gastos quedarán sin sobre y su saldo desaparecerá.") },
            confirmButton = {
                TextButton(onClick = {
                    vm.deleteEnvelope(envelope)
                    deleting = null
                }) { Text("Borrar", color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = { TextButton(onClick = { deleting = null }) { Text("Cancelar") } },
        )
    }
}

@Composable
private fun Content(
    data: Summary,
    onAssign: (Transaction) -> Unit,
    onDelete: (Envelope) -> Unit,
    vm: MainViewModel,
    onNewEnvelope: () -> Unit,
) {
    val names = data.envelopes.associate { it.id to it.name }
    val loose = data.transactions.count { it.envelopeId == null }
    LazyColumn(
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
        modifier = Modifier.fillMaxSize(),
    ) {
        item { Hero(data) }

        if (data.envelopes.isEmpty()) {
            item {
                Card(Modifier.fillMaxWidth(), colors = CardDefaults.cardColors(MaterialTheme.colorScheme.surfaceContainerLow)) {
                    Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Text("Empieza con tus sobres", style = MaterialTheme.typography.titleMedium)
                        Text(
                            "Un sobre es una parte de tu dinero reservada para algo (alquiler, comida, ahorro…).",
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        Button(onClick = vm::createExampleEnvelopes, Modifier.fillMaxWidth()) { Text("Crear sobres de ejemplo") }
                        TextButton(onClick = onNewEnvelope, Modifier.fillMaxWidth()) { Text("Crear el mío") }
                    }
                }
            }
        }

        if (loose > 0) {
            item {
                Surface(
                    color = MaterialTheme.colorScheme.error.copy(alpha = 0.12f),
                    shape = MaterialTheme.shapes.medium,
                ) {
                    Text(
                        "$loose ${if (loose == 1) "movimiento sin sobre" else "movimientos sin sobre"}: tócalos abajo para asignarlos",
                        Modifier.padding(12.dp),
                        color = MaterialTheme.colorScheme.error,
                        style = MaterialTheme.typography.bodyMedium,
                        fontWeight = FontWeight.Medium,
                    )
                }
            }
        }

        GROUPS.forEach { (key, label) ->
            val inGroup = data.envelopes.filter { it.group == key }
            if (inGroup.isEmpty()) return@forEach
            item(key = "g-$key") { SectionTitle(label, inGroup.sumOf { it.balance }) }
            items(inGroup, key = { it.id }) { EnvelopeCard(it, data, onDelete = { onDelete(it) }) }
        }

        if (data.upcoming.isNotEmpty()) {
            item { SectionTitle("Próximos cobros") }
            items(data.upcoming) { u ->
                Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("${shortDate(u.nextDate)} · ${u.description}", Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(money(u.amount), fontWeight = FontWeight.SemiBold, style = Numbers)
                }
            }
        }

        item { SectionTitle("Movimientos") }
        if (data.transactions.isEmpty()) {
            item { Text("Sin movimientos todavía.", color = MaterialTheme.colorScheme.onSurfaceVariant) }
        }
        items(data.transactions, key = { "tx-${it.id}" }) { tx ->
            val uncategorized = tx.envelopeId == null
            Row(
                Modifier
                    .fillMaxWidth()
                    .clip(MaterialTheme.shapes.small)
                    .clickable { onAssign(tx) }
                    .padding(vertical = 8.dp, horizontal = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(Modifier.weight(1f)) {
                    Text(tx.description, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(
                        "${shortDate(tx.date)} · ${if (uncategorized) "Asignar a un sobre" else names[tx.envelopeId]}",
                        style = MaterialTheme.typography.bodySmall,
                        color = if (uncategorized) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
                        fontWeight = if (uncategorized) FontWeight.SemiBold else null,
                    )
                }
                Text(money(tx.amount), fontWeight = FontWeight.SemiBold, style = Numbers)
            }
        }
    }
}

// Cifras de ancho fijo: los importes alinean en columna y no "bailan" al cambiar.
private val Numbers
    @Composable get() = MaterialTheme.typography.bodyLarge.copy(fontFeatureSettings = "tnum")

@Composable
private fun Hero(data: Summary) {
    val total = data.envelopes.sumOf { it.balance }
    Surface(color = MaterialTheme.colorScheme.primaryContainer, shape = MaterialTheme.shapes.large, modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text("Disponible en tus sobres", color = MaterialTheme.colorScheme.onPrimaryContainer)
            Text(
                money(total),
                style = MaterialTheme.typography.headlineLarge.copy(fontFeatureSettings = "tnum"),
                color = if (total < 0) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onPrimaryContainer,
            )
            Text(
                "Periodo ${shortDate(data.period.start)} – ${shortDate(data.period.end)}",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onPrimaryContainer,
            )
        }
    }
}

@Composable
private fun SectionTitle(text: String, total: Int? = null) {
    Row(Modifier.fillMaxWidth().padding(top = 14.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(text, style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
        if (total != null) Text(money(total), color = MaterialTheme.colorScheme.onSurfaceVariant, style = Numbers)
    }
}

@Composable
private fun EnvelopeCard(e: Envelope, data: Summary, onDelete: () -> Unit) {
    val risk = e.atRisk && e.runOutDate != null
    var open by remember { mutableStateOf(false) }
    val groupColor = GroupColors[e.group] ?: Green
    val budget = e.balance + e.spentInPeriod
    val left = if (budget > 0) (e.balance.toFloat() / budget).coerceIn(0f, 1f) else 0f
    Card(
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow),
        border = if (risk) BorderStroke(1.dp, MaterialTheme.colorScheme.error) else null,
        modifier = Modifier.fillMaxWidth().clickable { open = !open },
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(10.dp).clip(CircleShape).background(groupColor))
                Text(e.name, style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f).padding(start = 10.dp))
                Text(
                    money(e.balance),
                    style = MaterialTheme.typography.titleLarge.copy(fontFeatureSettings = "tnum"),
                    color = if (e.balance < 0) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface,
                )
            }
            LinearProgressIndicator(
                progress = { left },
                modifier = Modifier.fillMaxWidth().height(6.dp).clip(CircleShape),
                color = if (risk) MaterialTheme.colorScheme.error else groupColor,
                trackColor = MaterialTheme.colorScheme.surfaceVariant,
                gapSize = 0.dp,
                drawStopIndicator = {},
            )
            Text(
                when {
                    risk && e.runOutDate == data.today -> "Sobre agotado"
                    risk -> "A este ritmo se acaba el ${shortDate(e.runOutDate!!)}"
                    e.dailyAllowance > 0 -> "Puedes gastar ${money(e.dailyAllowance)}/día hasta el ${shortDate(data.period.end)}"
                    else -> "Sin saldo"
                },
                style = MaterialTheme.typography.bodySmall,
                color = if (risk) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
                fontWeight = if (risk) FontWeight.SemiBold else null,
            )
            if (open) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        "Gastado este periodo: ${money(e.spentInPeriod)}",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.weight(1f),
                    )
                    TextButton(onClick = onDelete) { Text("Borrar sobre", color = MaterialTheme.colorScheme.error) }
                }
            }
        }
    }
}
