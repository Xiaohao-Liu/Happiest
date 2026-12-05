package dev.happiest.prototype

import android.app.Activity
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File

@InvokeArg
class UpdateArgs {
    lateinit var path: String
    var versionCode: Long = 0
}

@TauriPlugin
class PhoneUpdatePlugin(private val activity: Activity) : Plugin(activity) {
    @Suppress("DEPRECATION")
    private fun version(info: PackageInfo): Long {
        return if (Build.VERSION.SDK_INT >= 28) info.longVersionCode else info.versionCode.toLong()
    }

    @Suppress("DEPRECATION")
    private fun signerFlags(): Int {
        return if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES
        else PackageManager.GET_SIGNATURES
    }

    @Suppress("DEPRECATION")
    private fun signers(info: PackageInfo): Set<String> {
        val signatures = if (Build.VERSION.SDK_INT >= 28) info.signingInfo?.apkContentsSigners
        else info.signatures
        return signatures?.map { it.toCharsString() }?.toSet() ?: emptySet()
    }

    @Command
    @Suppress("DEPRECATION")
    fun deviceInfo(invoke: Invoke) {
        try {
            val info = activity.packageManager.getPackageInfo(activity.packageName, 0)
            invoke.resolve(JSObject().apply {
                put("model", Build.MODEL)
                put("manufacturer", Build.MANUFACTURER)
                put("package", activity.packageName)
                put("version", info.versionName ?: version(info).toString())
                put("versionCode", version(info))
            })
        } catch (_: Exception) {
            invoke.reject("无法读取 Android 机型和版本。")
        }
    }

    @Command
    @Suppress("DEPRECATION")
    fun installUpdate(invoke: Invoke) {
        val args = invoke.parseArgs(UpdateArgs::class.java)
        activity.runOnUiThread {
            try {
                val folder = File(activity.cacheDir, "updates").canonicalFile
                val apk = File(args.path).canonicalFile
                if (apk.parentFile != folder || !apk.name.endsWith(".apk") || !apk.isFile) {
                    invoke.reject("请先下载更新包。")
                    return@runOnUiThread
                }
                val manager = activity.packageManager
                val current = manager.getPackageInfo(activity.packageName, signerFlags())
                val candidate = manager.getPackageArchiveInfo(apk.path, signerFlags())
                if (candidate == null || candidate.packageName != activity.packageName ||
                    version(candidate) != args.versionCode || version(candidate) <= version(current)) {
                    invoke.reject("APK 的应用标识或版本不匹配。")
                    return@runOnUiThread
                }
                val installedSigners = signers(current)
                if (installedSigners.isEmpty() || installedSigners != signers(candidate)) {
                    invoke.reject("此 APK 的签名和已安装版本不同。请选用同一签名构建的 APK。")
                    return@runOnUiThread
                }
                val needsPermission = Build.VERSION.SDK_INT >= 26 && !manager.canRequestPackageInstalls()
                if (needsPermission) {
                    val settings = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + activity.packageName))
                    activity.startActivity(settings)
                } else {
                    val uri = FileProvider.getUriForFile(activity, activity.packageName + ".fileprovider", apk)
                    val installer = Intent(Intent.ACTION_VIEW)
                        .setDataAndType(uri, "application/vnd.android.package-archive")
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    activity.startActivity(installer)
                }
                invoke.resolve(JSObject().apply { put("needsPermission", needsPermission) })
            } catch (_: Exception) {
                invoke.reject("无法打开 Android 安装界面。")
            }
        }
    }
}
