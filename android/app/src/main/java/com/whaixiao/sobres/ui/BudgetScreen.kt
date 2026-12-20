package com.whaixiao.sobres.ui

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.HorizontalDivider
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
import androidx.compose.ui.graphics.Color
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

private enum class Dialog { Expense, Income, Envelope }

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun BudgetScreen(vm: MainViewModel) {
    val snackbar = remember { SnackbarHostState() }
    var dialog by remember { mutableStateOf<Dialog?>(null) }
    var assigning by remember { mutableStateOf<Transaction?>(null) }
    var deleting by remember { mutableStateOf<Envelope?>(null) }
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
                title = {
                    Column {
                        Text("✉️ Sobres")
                        if (data != null) {
                            Text(
                                "${shortDate(data.period.start)} – ${shortDate(data.period.end)} · " +
                                    "disponible ${money(data.envelopes.sumOf { it.balance })}",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                },
                actions = { TextButton(onClick = vm::logout) { Text("Salir") } },
            )
        },
        bottomBar = {
            if (data != null && data.envelopes.isNotEmpty()) {
                Surface(tonalElevation = 3.dp) {
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .padding(PaddingValues(12.dp, 8.dp))
                            .navigationBarsPadding(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Button(onClick = { dialog = Dialog.Expense }, Modifier.weight(1f)) { Text("Gasto") }
                        FilledTonalButton(onClick = { dialog = Dialog.Income }, Modifier.weight(1f)) { Text("Paga") }
                        FilledTonalButton(
                            onClick = { pickCsv.launch(arrayOf("text/*", "application/vnd.ms-excel", "*/*")) },
                            Modifier.weight(1f),
                        ) { Text("CSV") }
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
                            if (vm.busy) "Cargando…" else "Desliza hacia abajo para reintentar",
                            Modifier.padding(24.dp),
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
    LazyColumn(
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
        modifier = Modifier.fillMaxSize(),
    ) {
        if (data.envelopes.isEmpty()) {
            item {
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Text("Aún no tienes sobres. Crea los tuyos o empieza con unos de ejemplo.")
                        Button(onClick = vm::createExampleEnvelopes) { Text("Crear sobres de ejemplo") }
                    }
                }
            }
        }
        items(data.envelopes, key = { it.id }) { envelope ->
            EnvelopeCard(envelope, data, onDelete = { onDelete(envelope) })
        }
        item {
            TextButton(onClick = onNewEnvelope) { Text("+ Nuevo sobre") }
        }

        if (data.upcoming.isNotEmpty()) {
            item { SectionTitle("Próximos cobros recurrentes") }
            items(data.upcoming) { u ->
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("${shortDate(u.nextDate)} · ${u.description}", Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(money(u.amount), fontWeight = FontWeight.SemiBold)
                }
            }
        }

        item { SectionTitle("Movimientos") }
        if (data.transactions.isEmpty()) {
            item { Text("Sin movimientos todavía.", color = MaterialTheme.colorScheme.onSurfaceVariant) }
        }
        items(data.transactions, key = { "tx-${it.id}" }) { tx ->
            val uncategorized = tx.envelopeId == null
            Column(
                Modifier
                    .fillMaxWidth()
                    .clickable { onAssign(tx) }
                    .padding(vertical = 6.dp),
            ) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(tx.description, Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(money(tx.amount), fontWeight = FontWeight.SemiBold)
                }
                Text(
                    "${shortDate(tx.date)} · ${if (uncategorized) "Sin sobre: toca para asignar" else names[tx.envelopeId]}",
                    style = MaterialTheme.typography.bodySmall,
                    color = if (uncategorized) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            HorizontalDivider()
        }
    }
}

@Composable
private fun SectionTitle(text: String) {
    Text(text, style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(top = 12.dp))
}

@Composable
private fun EnvelopeCard(e: Envelope, data: Summary, onDelete: () -> Unit) {
    val risk = e.atRisk && e.runOutDate != null
    Card(
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow),
        border = if (risk) androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.error) else null,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(e.name, style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                GroupTag(e.group)
            }
            Text(
                money(e.balance),
                style = MaterialTheme.typography.headlineMedium,
                fontWeight = FontWeight.Bold,
                color = if (e.balance < 0) MaterialTheme.colorScheme.error else Color.Unspecified,
            )
            Text(
                if (e.dailyAllowance > 0) "${money(e.dailyAllowance)}/día hasta el ${shortDate(data.period.end)}" else "Sin saldo",
            )
            if (risk) {
                Text(
                    if (e.runOutDate == data.today) "Sobre agotado"
                    else "Al ritmo actual te quedas sin ${e.name.lowercase()} el ${shortDate(e.runOutDate!!)}",
                    color = MaterialTheme.colorScheme.error,
                    fontWeight = FontWeight.SemiBold,
                )
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    "Gastado este periodo: ${money(e.spentInPeriod)}",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.weight(1f),
                )
                TextButton(onClick = onDelete) { Text("Borrar") }
            }
        }
    }
}

@Composable
private fun GroupTag(group: String) {
    Surface(color = GroupColors[group] ?: Green, shape = MaterialTheme.shapes.extraLarge) {
        Text(
            GROUPS[group] ?: group,
            color = Color.White,
            style = MaterialTheme.typography.labelSmall,
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp),
        )
    }
}
