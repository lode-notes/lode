package app.lode.mobile

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.RemoteViews

class CaptureWidgetProvider : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, widgetIds: IntArray) {
    val views = RemoteViews(context.packageName, R.layout.lode_capture_widget)
    views.setOnClickPendingIntent(R.id.lode_widget_capture, shortcut(context, "capture"))
    views.setOnClickPendingIntent(R.id.lode_widget_today, shortcut(context, "today"))
    manager.updateAppWidget(widgetIds, views)
  }

  private fun shortcut(context: Context, action: String): PendingIntent {
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse("lode://$action"), context, MainActivity::class.java)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
  }
}
