package app.lode.mobile

import android.app.Activity
import android.content.Context
import android.os.Bundle
import android.os.CancellationSignal
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.print.PageRange
import android.print.PrintAttributes
import android.print.PrintDocumentAdapter
import android.print.PrintManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.annotation.Keep
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.Plugin

@InvokeArg
@Keep
class PrintDocument {
  lateinit var name: String
  lateinit var html: String
  var slides: Boolean = false
}

@TauriPlugin
@Keep
class PrintPlugin(private val activity: Activity) : Plugin(activity) {
  private var printing = false

  @Command
  fun printDocument(invoke: Invoke) {
    val document = invoke.parseArgs(PrintDocument::class.java)
    activity.runOnUiThread {
      if (printing || activity.isFinishing || activity.isDestroyed) {
        invoke.reject("A print job is already open or the app is closing.")
        return@runOnUiThread
      }
      // A separate WebView prevents the editor UI and its IPC from entering the print document.
      val view = WebView(activity)
      printing = true
      val handler = Handler(Looper.getMainLooper())
      var loading = true
      var destroyed = false
      fun destroyView() {
        if (destroyed) return
        destroyed = true
        printing = false
        view.destroy()
      }
      val timeout = Runnable {
        if (loading) {
          loading = false
          destroyView()
          invoke.reject("The document took too long to load for printing.")
        }
      }
      view.settings.apply {
        javaScriptEnabled = false
        allowFileAccess = false
        allowContentAccess = false
        blockNetworkLoads = true
      }
      view.webViewClient = object : WebViewClient() {
        override fun onPageFinished(webView: WebView, url: String) {
          if (!loading) return
          loading = false
          handler.removeCallbacks(timeout)
          try {
            val manager = activity.getSystemService(Context.PRINT_SERVICE) as PrintManager
            val adapter = view.createPrintDocumentAdapter(document.name)
            val attributes = PrintAttributes.Builder()
            if (document.slides) attributes.setMediaSize(PrintAttributes.MediaSize.UNKNOWN_LANDSCAPE)
            manager.print(document.name, object : PrintDocumentAdapter() {
              override fun onStart() = adapter.onStart()
              override fun onLayout(old: PrintAttributes, new: PrintAttributes, cancel: CancellationSignal,
                                    result: LayoutResultCallback, extras: Bundle) = adapter.onLayout(old, new, cancel, result, extras)
              override fun onWrite(pages: Array<PageRange>, destination: ParcelFileDescriptor, cancel: CancellationSignal,
                                   result: WriteResultCallback) = adapter.onWrite(pages, destination, cancel, result)
              override fun onFinish() {
                try { adapter.onFinish() } finally { destroyView() }
              }
            }, attributes.build())
            invoke.resolve()
          } catch (error: Exception) {
            destroyView()
            invoke.reject("Could not open Android printing.", error)
          }
        }

        override fun onRenderProcessGone(webView: WebView, detail: RenderProcessGoneDetail): Boolean {
          handler.removeCallbacks(timeout)
          destroyView()
          if (loading) {
            loading = false
            invoke.reject("The document could not be rendered for printing.")
          }
          return true
        }
      }
      handler.postDelayed(timeout, 30_000)
      view.loadDataWithBaseURL(null, document.html, "text/html", "UTF-8", null)
    }
  }
}
