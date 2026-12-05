package dev.happiest.prototype

import android.app.Activity
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File
import java.io.FileNotFoundException
import java.security.KeyStore
import java.security.MessageDigest
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

@InvokeArg
class SshCredentialArgs {
    lateinit var account: String
    var credential: String? = null
}

@TauriPlugin
class SshCredentialsPlugin(private val activity: Activity) : Plugin(activity) {
    private val alias = "happiest.ssh.credentials.v1"
    private val version: Byte = 1
    private val ivSize = 12
    private val maxSize = 256 * 1024

    private fun record(account: String): AtomicFile {
        require(account.isNotEmpty() && account.length <= 2048)
        val hash = MessageDigest.getInstance("SHA-256")
            .digest(account.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
        return AtomicFile(File(File(activity.noBackupFilesDir, "ssh-credentials"), hash))
    }

    private fun key(create: Boolean): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(alias, null) as? SecretKey)?.let { return it }
        check(create)
        val spec = KeyGenParameterSpec.Builder(
            alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
        ).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
            .apply { init(spec) }.generateKey()
    }

    @Command
    @Synchronized
    fun readCredential(invoke: Invoke) {
        try {
            val account = invoke.parseArgs(SshCredentialArgs::class.java).account
            val encrypted = record(account).readFully()
            require(encrypted.size in (1 + ivSize + 16)..(maxSize + 1 + ivSize + 16) && encrypted[0] == version)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, key(false), GCMParameterSpec(128, encrypted, 1, ivSize))
            cipher.updateAAD(account.toByteArray(Charsets.UTF_8))
            val plaintext = cipher.doFinal(encrypted, 1 + ivSize, encrypted.size - 1 - ivSize)
            try {
                invoke.resolve(JSObject().apply { put("credential", plaintext.toString(Charsets.UTF_8)) })
            } finally {
                plaintext.fill(0)
            }
        } catch (_: FileNotFoundException) {
            invoke.reject("此手机没有此连接的凭据，请重新输入密码或私钥。")
        } catch (_: Exception) {
            invoke.reject("无法读取 Android 保存的 SSH 凭据，请重新输入。")
        }
    }

    @Command
    @Synchronized
    fun saveCredential(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(SshCredentialArgs::class.java)
            val record = record(args.account)
            val plaintext = requireNotNull(args.credential).toByteArray(Charsets.UTF_8)
            try {
                require(plaintext.size in 1..maxSize)
                val cipher = Cipher.getInstance("AES/GCM/NoPadding")
                cipher.init(Cipher.ENCRYPT_MODE, key(true))
                cipher.updateAAD(args.account.toByteArray(Charsets.UTF_8))
                val ciphertext = cipher.doFinal(plaintext)
                check(cipher.iv.size == ivSize)
                val stream = record.startWrite()
                try {
                    stream.write(version.toInt())
                    stream.write(cipher.iv)
                    stream.write(ciphertext)
                    record.finishWrite(stream)
                } catch (error: Exception) {
                    record.failWrite(stream)
                    throw error
                }
            } finally {
                plaintext.fill(0)
            }
            invoke.resolve()
        } catch (_: Exception) {
            invoke.reject("已连接，Android 未能保存 SSH 凭据。")
        }
    }

    @Command
    @Synchronized
    fun forgetCredential(invoke: Invoke) {
        try {
            val account = invoke.parseArgs(SshCredentialArgs::class.java).account
            val entry = record(account)
            entry.delete()
            check(!entry.baseFile.exists())
            invoke.resolve()
        } catch (_: Exception) {
            invoke.reject("无法移除此手机保存的 SSH 凭据。")
        }
    }
}
