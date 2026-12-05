package dev.happiest.prototype

import android.app.Activity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

@TauriPlugin
class BackNavigationPlugin(private val activity: Activity) : Plugin(activity) {
    @Command
    fun hideKeyboard(invoke: Invoke) {
        activity.runOnUiThread {
            val window = activity.window
            val view = window.decorView
            val ime = WindowInsetsCompat.Type.ime()
            val visible = ViewCompat.getRootWindowInsets(view)?.isVisible(ime) == true
            if (visible) WindowCompat.getInsetsController(window, view).hide(ime)
            invoke.resolve(JSObject().apply { put("handled", visible) })
        }
    }

    @Command
    fun moveToBackground(invoke: Invoke) {
        activity.runOnUiThread {
            val moved = activity.moveTaskToBack(true)
            invoke.resolve(JSObject().apply { put("handled", moved) })
        }
    }
}
