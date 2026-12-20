package app.lode.mobile

import android.app.Activity
import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import android.util.Base64
import androidx.annotation.Keep
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File
import java.io.FileNotFoundException
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

@Keep
@InvokeArg
class SyncCredential {
  lateinit var name: String
  var value: String? = null
}

@Keep
@TauriPlugin
class SyncCredentialsPlugin(private val activity: Activity) : Plugin(activity) {
  @Command
  fun device(invoke: Invoke) {
    activity.runOnUiThread {
      val active = (activity as LifecycleOwner).lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)
      invoke.resolve(JSObject().put("directory", activity.noBackupFilesDir.absolutePath).put("active", active))
    }
  }

  @Command
  fun scheduleSync(invoke: Invoke) {
    SyncJob.schedule(activity.applicationContext)
    invoke.resolve()
  }

  @Command
  fun readCredential(invoke: Invoke) = read(invoke, false)

  @Command
  fun readPluginSecret(invoke: Invoke) = read(invoke, true)

  private fun read(invoke: Invoke, pluginSecret: Boolean) {
    try {
      val args = invoke.parseArgs(SyncCredential::class.java)
      val value = CredentialStorage.read(activity, args.name, pluginSecret)
      invoke.resolve(if (value == null) JSObject() else JSObject().put("value", value))
    } catch (_: Exception) {
      invoke.reject("Could not read the credential from Android Keystore.")
    }
  }

  @Command
  fun writeCredential(invoke: Invoke) = write(invoke, false)

  @Command
  fun writePluginSecret(invoke: Invoke) = write(invoke, true)

  private fun write(invoke: Invoke, pluginSecret: Boolean) {
    try {
      val args = invoke.parseArgs(SyncCredential::class.java)
      CredentialStorage.write(activity, args.name, args.value, pluginSecret)
      invoke.resolve()
    } catch (_: Exception) {
      invoke.reject("Could not update the credential in Android Keystore.")
    }
  }
}

internal object CredentialStorage {
  private val credentialNames = Regex("[a-f0-9]{64}-(session|[a-f0-9-]{36}-[a-f0-9-]{36}(-(name|label))?)")

  private fun key(create: Boolean, alias: String): SecretKey {
    val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (store.getKey(alias, null) as? SecretKey)?.let { return it }
    check(create) { "Missing device credential key" }
    return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
      init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(256)
        .build())
      generateKey()
    }
  }

  @Synchronized
  fun read(context: Context, name: String, pluginSecret: Boolean = false): String? {
    val (directory, alias) = storage(context, name, pluginSecret)
    val file = AtomicFile(File(directory, name))
    val encrypted = try { file.readFully() } catch (missing: FileNotFoundException) {
      check(!file.baseFile.exists())
      return null
    }
    require(encrypted.size >= 28)
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.DECRYPT_MODE, key(false, alias), GCMParameterSpec(128, encrypted, 0, 12))
    cipher.updateAAD(name.toByteArray(Charsets.UTF_8))
    val plaintext = cipher.doFinal(encrypted, 12, encrypted.size - 12)
    return try {
      Base64.encodeToString(plaintext, Base64.NO_WRAP)
    } finally {
      plaintext.fill(0)
    }
  }

  private fun storage(context: Context, name: String, pluginSecret: Boolean): Pair<File, String> {
    if (pluginSecret) {
      require(name.length == 64 && name.all { it in '0'..'9' || it in 'a'..'f' })
      return File(context.noBackupFilesDir, "lode-plugin-secrets") to "lode-plugin-secrets-v1"
    }
    require(credentialNames.matches(name))
    return File(context.noBackupFilesDir, "lode-sync-credentials") to "lode-sync-local-v1"
  }

  @Synchronized
  fun write(context: Context, name: String, value: String?, pluginSecret: Boolean = false) {
    val (directory, alias) = storage(context, name, pluginSecret)
    val file = AtomicFile(File(directory, name))
    if (value == null) {
      file.delete()
      check(!file.baseFile.exists())
      return
    }
    check(directory.isDirectory || directory.mkdirs())
    val plaintext = Base64.decode(value, Base64.NO_WRAP)
    val encrypted = try {
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      cipher.init(Cipher.ENCRYPT_MODE, key(true, alias))
      cipher.updateAAD(name.toByteArray(Charsets.UTF_8))
      cipher.iv + cipher.doFinal(plaintext)
    } finally {
      plaintext.fill(0)
    }
    val stream = file.startWrite()
    try {
      stream.write(encrypted)
      stream.fd.sync()
      file.finishWrite(stream)
    } catch (error: Exception) {
      file.failWrite(stream)
      throw error
    }
    check(file.readFully().contentEquals(encrypted))
  }
}
