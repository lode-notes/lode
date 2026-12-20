package app.lode.mobile

import android.app.Activity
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
  private val alias = "lode-sync-local-v1"
  private val credentialNames = Regex("[a-f0-9]{64}-(session|[a-f0-9-]{36}-[a-f0-9-]{36}(-name)?)")
  private val directory = File(activity.noBackupFilesDir, "lode-sync-credentials")

  @Command
  fun device(invoke: Invoke) {
    activity.runOnUiThread {
      val active = (activity as LifecycleOwner).lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)
      invoke.resolve(JSObject().put("directory", activity.noBackupFilesDir.absolutePath).put("active", active))
    }
  }

  private val pluginDirectory = File(activity.noBackupFilesDir, "lode-plugin-secrets")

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

  @Command
  @Synchronized
  fun readCredential(invoke: Invoke) = read(invoke, false)

  @Command
  @Synchronized
  fun readPluginSecret(invoke: Invoke) = read(invoke, true)

  private fun read(invoke: Invoke, pluginSecret: Boolean) {
    try {
      val args = invoke.parseArgs(SyncCredential::class.java)
      val (directory, alias) = storage(args.name, pluginSecret)
      val file = AtomicFile(File(directory, args.name))
      val encrypted = try { file.readFully() } catch (missing: FileNotFoundException) {
        check(!file.baseFile.exists())
        invoke.resolve(JSObject())
        return
      }
      require(encrypted.size >= 28)
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      cipher.init(Cipher.DECRYPT_MODE, key(false, alias), GCMParameterSpec(128, encrypted, 0, 12))
      cipher.updateAAD(args.name.toByteArray(Charsets.UTF_8))
      val plaintext = cipher.doFinal(encrypted, 12, encrypted.size - 12)
      try {
        invoke.resolve(JSObject().put("value", Base64.encodeToString(plaintext, Base64.NO_WRAP)))
      } finally {
        plaintext.fill(0)
      }
    } catch (_: Exception) {
      invoke.reject("Could not read the credential from Android Keystore.")
    }
  }

  @Command
  @Synchronized
  fun writeCredential(invoke: Invoke) = write(invoke, false)

  @Command
  @Synchronized
  fun writePluginSecret(invoke: Invoke) = write(invoke, true)

  private fun storage(name: String, pluginSecret: Boolean): Pair<File, String> {
    if (pluginSecret) {
      require(name.length == 64 && name.all { it in '0'..'9' || it in 'a'..'f' })
      return pluginDirectory to "lode-plugin-secrets-v1"
    }
    require(credentialNames.matches(name))
    return directory to alias
  }

  private fun write(invoke: Invoke, pluginSecret: Boolean) {
    try {
      val args = invoke.parseArgs(SyncCredential::class.java)
      val (directory, alias) = storage(args.name, pluginSecret)
      val file = AtomicFile(File(directory, args.name))
      val value = args.value
      if (value == null) {
        file.delete()
        check(!file.baseFile.exists())
      } else {
        check(directory.isDirectory || directory.mkdirs())
        val plaintext = Base64.decode(value, Base64.NO_WRAP)
        val encrypted = try {
          val cipher = Cipher.getInstance("AES/GCM/NoPadding")
          cipher.init(Cipher.ENCRYPT_MODE, key(true, alias))
          cipher.updateAAD(args.name.toByteArray(Charsets.UTF_8))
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
      invoke.resolve()
    } catch (_: Exception) {
      invoke.reject("Could not update the credential in Android Keystore.")
    }
  }
}
