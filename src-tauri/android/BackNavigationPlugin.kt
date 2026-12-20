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
    private val phone = PhoneWorkbench(activity)

    override fun load(webView: android.webkit.WebView) { phone.attach(webView) }
    override fun onDestroy(activity: androidx.appcompat.app.AppCompatActivity) { phone.dispose() }

    @Command
    fun workbench(invoke: Invoke) {
        val args = invoke.parseArgs(WorkbenchArgs::class.java)
        val model = org.json.JSONObject(args.model)
        activity.runOnUiThread {
            try {
                phone.update(model, args.events)
                invoke.resolve(JSObject().apply { put("handled", true) })
            } catch (e: Exception) {
                phone.dispose()
                invoke.reject("Cannot present the Android workbench", e)
            }
        }
    }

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
