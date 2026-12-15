package app.lode.mobile

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import android.util.Base64
import androidx.activity.result.ActivityResult
import androidx.annotation.Keep
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import org.json.JSONArray
import java.io.ByteArrayOutputStream

@Keep
@InvokeArg
class ExternalFolderArgs {
  lateinit var tree: String
  var parts: List<String> = emptyList()
  var offset: Int = 0
  var limit: Int = 100
}

@Keep
@TauriPlugin
class PluginFolders(private val activity: Activity) : Plugin(activity) {
  private var picking = false
  private val resolver = activity.contentResolver
  private val columns = arrayOf(Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE)
  private data class Entry(val id: String, val name: String, val folder: Boolean)

  @Command
  fun pick(invoke: Invoke) {
    activity.runOnUiThread {
      if (picking) {
        invoke.reject("An external folder picker is already open.")
        return@runOnUiThread
      }
      picking = true
      try {
        startActivityForResult(invoke, Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
          addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }, "picked")
      } catch (error: Exception) {
        picking = false
        invoke.reject("Could not open the external folder picker.", error)
      }
    }
  }

  @ActivityCallback
  fun picked(invoke: Invoke, result: ActivityResult) {
    picking = false
    val uri = result.data?.data
    if (result.resultCode != Activity.RESULT_OK || uri == null || !DocumentsContract.isTreeUri(uri)) {
      invoke.resolve(JSObject())
    } else {
      // The Rust session holds the tree URI. Never forward it to the WebView.
      invoke.resolve(JSObject().put("uri", uri.toString()))
    }
  }

  private fun visible(name: String) = name.isNotEmpty() && !name.startsWith('.') &&
    name.none { it.isISOControl() || it == '/' || it == '\\' || it == ':' }

  private fun children(tree: Uri, id: String): List<Entry> {
    val uri = DocumentsContract.buildChildDocumentsUriUsingTree(tree, id)
    return checkNotNull(resolver.query(uri, columns, null, null, null)).use { cursor ->
      val entries = mutableListOf<Entry>()
      var count = 0
      while (cursor.moveToNext()) {
        check(++count <= 20_000)
        val name = cursor.getString(1) ?: continue
        if (visible(name)) entries.add(Entry(cursor.getString(0), name, cursor.getString(2) == Document.MIME_TYPE_DIR))
      }
      entries
    }
  }

  private fun resolve(tree: Uri, parts: List<String>): Entry {
    require(tree.scheme == "content" && DocumentsContract.isTreeUri(tree))
    require(parts.size <= 32 && parts.all(::visible))
    var entry = Entry(DocumentsContract.getTreeDocumentId(tree), "", true)
    for (part in parts) {
      check(entry.folder)
      entry = checkNotNull(children(tree, entry.id).singleOrNull { it.name == part })
    }
    return entry
  }

  @Command
  fun entries(invoke: Invoke) = respond(invoke) { args, tree ->
    val parent = resolve(tree, args.parts)
    check(parent.folder)
    val entries = JSONArray()
    children(tree, parent.id).groupBy { it.name }.values.mapNotNull { it.singleOrNull() }
      .sortedBy { it.name }.drop(args.offset).take(args.limit).forEach { entry ->
        entries.put(JSObject().put("name", entry.name).put("kind", if (entry.folder) "folder" else "file"))
      }
    JSObject().put("entries", entries)
  }

  @Command
  fun read(invoke: Invoke) = respond(invoke) { args, tree ->
    val entry = resolve(tree, args.parts)
    check(!entry.folder)
    val uri = DocumentsContract.buildDocumentUriUsingTree(tree, entry.id)
    val bytes = checkNotNull(resolver.openInputStream(uri)).use { stream ->
      val output = ByteArrayOutputStream()
      val buffer = ByteArray(8192)
      while (true) {
        val count = stream.read(buffer)
        if (count < 0) break
        check(output.size() + count <= 16 * 1024 * 1024)
        output.write(buffer, 0, count)
      }
      output.toByteArray()
    }
    JSObject().put("data", Base64.encodeToString(bytes, Base64.NO_WRAP))
  }

  private fun respond(invoke: Invoke, run: (ExternalFolderArgs, Uri) -> JSObject) {
    try {
      val args = invoke.parseArgs(ExternalFolderArgs::class.java)
      invoke.resolve(run(args, Uri.parse(args.tree)))
    } catch (_: Exception) {
      invoke.reject("Could not access this entry in the selected external folder.")
    }
  }
}
