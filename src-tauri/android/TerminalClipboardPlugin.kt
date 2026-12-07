package dev.happiest.prototype

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.Plugin

@InvokeArg
class TerminalClipboardArgs {
    lateinit var text: String
}

@TauriPlugin
class TerminalClipboardPlugin(private val activity: Activity) : Plugin(activity) {
    @Command
    fun copyText(invoke: Invoke) {
        val text = invoke.parseArgs(TerminalClipboardArgs::class.java).text
        activity.runOnUiThread {
            try {
                require(text.isNotEmpty() && text.toByteArray(Charsets.UTF_8).size <= 65536 && !text.contains('\u0000'))
                activity.getSystemService(ClipboardManager::class.java)
                    .setPrimaryClip(ClipData.newPlainText("Happiest", text))
                invoke.resolve()
            } catch (_: Exception) {
                invoke.reject("Could not write terminal clipboard")
            }
        }
    }
}
