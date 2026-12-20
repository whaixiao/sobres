package com.whaixiao.sobres

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import com.whaixiao.sobres.ui.BudgetScreen
import com.whaixiao.sobres.ui.LoginScreen
import com.whaixiao.sobres.ui.SobresTheme

class MainActivity : ComponentActivity() {
    private val vm: MainViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            SobresTheme {
                if (vm.email == null) LoginScreen(vm) else BudgetScreen(vm)
            }
        }
    }
}
