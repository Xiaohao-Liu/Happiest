package dev.happiest.prototype

import android.app.Activity
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.InsetDrawable
import android.view.View
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

@InvokeArg
class SystemBarArgs {
    var dark: Boolean = false
}

@TauriPlugin
class BackNavigationPlugin(private val activity: Activity) : Plugin(activity) {
    private var dark: Boolean? = null

    // Tauri enables edge-to-edge. Older WebViews report neither the IME nor
    // the gesture/navigation area to CSS. Resize the whole viewport once so
    // xterm, dialogs and popovers all observe the same usable bounds.
    override fun load(webView: android.webkit.WebView) {
        val content = activity.findViewById<View>(android.R.id.content)
        var appearance: Triple<Boolean, Boolean, Insets>? = null
        ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
            val bounds = insets.getInsets(WindowInsetsCompat.Type.systemBars() or
                WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            // Three-button taskbars can follow the system theme even with a
            // per-app override. Keep their surface and icon contrast together.
            val systemDark = (view.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
                Configuration.UI_MODE_NIGHT_YES
            val nav = insets.getInsets(WindowInsetsCompat.Type.navigationBars())
            val next = Triple(dark ?: systemDark, systemDark, nav)
            if (appearance != next) {
                appearance = next
                fun surface(night: Boolean): ColorDrawable {
                    val gray = if (night) 37 else 239
                    return ColorDrawable(Color.rgb(gray, gray, gray))
                }
                activity.window.setBackgroundDrawable(surface(systemDark))
                view.background = InsetDrawable(surface(next.first), nav.left, nav.top, nav.right, nav.bottom)
                WindowCompat.getInsetsController(activity.window, view).apply {
                    isAppearanceLightStatusBars = !next.first
                    isAppearanceLightNavigationBars = !systemDark
                }
            }
            view.setPadding(bounds.left, bounds.top, bounds.right, bounds.bottom)
            WindowInsetsCompat.CONSUMED
        }
        ViewCompat.requestApplyInsets(content)
    }

    @Command
    fun systemBars(invoke: Invoke) {
        val args = invoke.parseArgs(SystemBarArgs::class.java)
        activity.runOnUiThread {
            dark = args.dark
            ViewCompat.requestApplyInsets(activity.findViewById(android.R.id.content))
            invoke.resolve()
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
