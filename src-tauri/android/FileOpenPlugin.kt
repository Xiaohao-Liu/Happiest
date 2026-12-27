package dev.happiest.prototype

import android.app.Activity
import android.content.ClipData
import android.content.Intent
import android.webkit.MimeTypeMap
import androidx.core.content.FileProvider
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.Plugin
import java.io.File
import java.util.Locale

@InvokeArg
class ExternalFileArgs {
    lateinit var path: String
}

@TauriPlugin
class FileOpenPlugin(private val activity: Activity) : Plugin(activity) {
    @Command
    fun openFile(invoke: Invoke) {
        val args = invoke.parseArgs(ExternalFileArgs::class.java)
        activity.runOnUiThread {
            try {
                val cache = File(activity.cacheDir, "external-files").canonicalFile
                val file = File(args.path).canonicalFile
                require(file.parentFile == cache && file.isFile) { "Invalid external file" }
                val uri = FileProvider.getUriForFile(activity, activity.packageName + ".fileprovider", file)
                val mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(file.extension.lowercase(Locale.ROOT))
                    ?: "application/octet-stream"
                val intent = Intent(Intent.ACTION_VIEW).setDataAndType(uri, mime)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                intent.clipData = ClipData.newRawUri(file.name, uri)
                activity.startActivity(Intent.createChooser(intent, file.name))
                invoke.resolve()
            } catch (error: Exception) {
                invoke.reject(error.message ?: "Could not open file")
            }
        }
    }
}
