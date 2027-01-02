package dev.happiest.prototype

import android.app.Activity
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.InsetDrawable
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import android.view.RoundedCorner
import android.view.View
import android.view.WindowInsets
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
import org.json.JSONArray

@InvokeArg
class DocumentArgs {
    var uri: String = ""
}

@InvokeArg
class SystemBarArgs {
    var background: Int = 0
}

@InvokeArg
class BackgroundSyncArgs {
    var enabled: Boolean? = null
}

@TauriPlugin
class BackNavigationPlugin(private val activity: Activity) : Plugin(activity) {
    private var background: Int? = null

    // A SAF document ID is opaque. Use the provider's display name instead
    // of turning a URI such as content://.../document/132 into file "132".
    @Command
    fun documentName(invoke: Invoke) {
        val uri = Uri.parse(invoke.parseArgs(DocumentArgs::class.java).uri)
        val name = runCatching {
            if (uri.scheme != "content") return@runCatching null
            activity.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
                ?.use { rows -> if (rows.moveToFirst()) rows.getString(0) else null }
        }.getOrNull()
        invoke.resolve(JSObject().apply { put("name", name.orEmpty()) })
    }

    // Tauri enables edge-to-edge. Older WebViews report neither the IME nor
    // the gesture/navigation area to CSS. Resize the whole viewport once so
    // xterm, dialogs and popovers all observe the same usable bounds.
    override fun load(webView: android.webkit.WebView) {
        // Plugin registration can follow the Activity's first onResume.
        WorkspaceSyncJob.visibility(activity, true)
        val content = activity.findViewById<View>(android.R.id.content)
        if (Build.VERSION.SDK_INT >= 29) activity.window.isStatusBarContrastEnforced = false
        var appearance: Triple<Int, Boolean, Insets>? = null
        ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
            val bounds = insets.getInsets(WindowInsetsCompat.Type.systemBars() or
                WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            // Three-button taskbars can follow the system theme even with a
            // per-app override. Keep their surface and icon contrast together.
            val systemDark = (view.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
                Configuration.UI_MODE_NIGHT_YES
            val nav = insets.getInsets(WindowInsetsCompat.Type.navigationBars())
            val gray = if (systemDark) 37 else 239
            val navigation = Color.rgb(gray, gray, gray)
            val next = Triple(background ?: navigation, systemDark, nav)
            if (appearance != next) {
                appearance = next
                activity.window.setBackgroundDrawable(ColorDrawable(navigation))
                view.background = InsetDrawable(ColorDrawable(next.first), nav.left, nav.top, nav.right, nav.bottom)
                WindowCompat.getInsetsController(activity.window, view).apply {
                    isAppearanceLightStatusBars = Color.luminance(next.first) > 0.179f
                    isAppearanceLightNavigationBars = !systemDark
                }
            }
            view.setPadding(bounds.left, bounds.top, bounds.right, bounds.bottom)
            WindowInsetsCompat.CONSUMED
        }
        ViewCompat.requestApplyInsets(content)
    }

    // CSS corner order, in dp. Only the outer screen edges should influence the panel.
    private fun cornerRadii(view: View): JSONArray {
        val result = JSONArray()
        if (Build.VERSION.SDK_INT < 31) return result
        val insets = view.rootWindowInsets ?: return result
        val keyboard = insets.isVisible(WindowInsets.Type.ime())
        val density = view.resources.displayMetrics.density
        for (position in intArrayOf(RoundedCorner.POSITION_TOP_LEFT, RoundedCorner.POSITION_TOP_RIGHT,
            RoundedCorner.POSITION_BOTTOM_RIGHT, RoundedCorner.POSITION_BOTTOM_LEFT)) {
            val bottom = position == RoundedCorner.POSITION_BOTTOM_LEFT || position == RoundedCorner.POSITION_BOTTOM_RIGHT
            val radius = if (bottom && keyboard) 0 else insets.getRoundedCorner(position)?.radius ?: 0
            result.put((radius / density).toDouble())
        }
        return result
    }

    @Command
    fun systemBars(invoke: Invoke) {
        val args = invoke.parseArgs(SystemBarArgs::class.java)
        activity.runOnUiThread {
            val content = activity.findViewById<View>(android.R.id.content)
            val color = args.background or Color.BLACK
            if (color != background) {
                background = color
                ViewCompat.requestApplyInsets(content)
            }
            val density = content.resources.displayMetrics.density
            invoke.resolve(JSObject().apply {
                put("radii", cornerRadii(content))
                put("insets", JSONArray(listOf(content.paddingLeft, content.paddingTop,
                    content.paddingRight, content.paddingBottom).map { (it / density).toDouble() }))
            })
        }
    }

    override fun onResume(activity: androidx.appcompat.app.AppCompatActivity) {
        WorkspaceSyncJob.visibility(activity, true)
    }

    override fun onStop(activity: androidx.appcompat.app.AppCompatActivity) {
        WorkspaceSyncJob.visibility(activity, false)
    }

    @Command
    fun backgroundSync(invoke: Invoke) {
        val args = invoke.parseArgs(BackgroundSyncArgs::class.java)
        activity.runOnUiThread {
            runCatching { WorkspaceSyncJob.configure(activity, args.enabled) }
                .onSuccess { enabled -> invoke.resolve(JSObject().apply { put("handled", enabled) }) }
                .onFailure { invoke.reject("Android 无法设置后台同步。") }
        }
    }

    // Room decision cards notify through the background pull; Android 13+ asks once for permission.
    @Command
    fun roomNotifications(invoke: Invoke) {
        activity.runOnUiThread {
            if (Build.VERSION.SDK_INT >= 33 && !RoomNotifier.enabled(activity)) {
                activity.requestPermissions(arrayOf("android.permission.POST_NOTIFICATIONS"), 32101)
            }
            invoke.resolve(JSObject().apply { put("handled", RoomNotifier.enabled(activity)) })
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
