package app.lode.mobile

import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.view.WindowManager
import android.widget.Toast
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    if (savedInstanceState == null) setIntent(captureShare(intent))
    enableEdgeToEdge(SystemBarStyle.dark(Color.TRANSPARENT), SystemBarStyle.dark(Color.TRANSPARENT))
    super.onCreate(savedInstanceState)
    window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
    val content = findViewById<View>(android.R.id.content)
    content.setBackgroundColor(Color.rgb(32, 32, 35))
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
      val keyboard = insets.getInsets(WindowInsetsCompat.Type.ime())
      view.setPadding(bars.left, bars.top, bars.right, maxOf(bars.bottom, keyboard.bottom))
      WindowInsetsCompat.CONSUMED
    }
    ViewCompat.requestApplyInsets(content)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(captureShare(intent))
  }

  private fun captureShare(intent: Intent): Intent {
    if (intent.action != Intent.ACTION_SEND || intent.type != "text/plain") return intent
    val text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()
    if (text.isNullOrBlank()) return intent

    // Deliver raw shared text through the existing Quick Capture shortcut queue.
    val link = Uri.Builder().scheme("lode").authority("capture")
      .appendQueryParameter("text", text).build()
    // Match the encoded URL limit in capture.rs.
    if (link.toString().length > 32 * 1024) {
      Toast.makeText(this, R.string.lode_share_too_long, Toast.LENGTH_LONG).show()
      return intent
    }
    return Intent(Intent.ACTION_VIEW, link)
  }
}
