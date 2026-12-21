package ai.ferni.nativeapp.platform

import ai.ferni.nativeapp.MainActivity
import ai.ferni.nativeapp.R
import ai.ferni.nativeapp.domain.DailyRhythmWidgetSnapshot
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews

/**
 * Privacy-safe Android Home Screen Daily Rhythm widget (superpowers flavor only).
 * Displays ONLY non-PII ritual completion count and streak days; zero names or personal content.
 */
class FerniDailyRhythmWidgetProvider : AppWidgetProvider() {
    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        val today = DailyRhythmWidgetSnapshot.utcTodayIso()
        val snap = SharedPrefsDailyRhythmPersistence(context).load(today)
        val completed = snap.effectiveCompletedToday(today)
        val total = snap.safeTotal
        val streakText = if (snap.safeBestStreak > 0) "${snap.safeBestStreak}-day best" else "Daily rhythm"

        val launch = PendingIntent.getActivity(
            context,
            0,
            Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        appWidgetIds.forEach { widgetId ->
            val views = RemoteViews(context.packageName, R.layout.widget_daily_rhythm).apply {
                setTextViewText(R.id.widget_rhythm_count, "$completed of $total today")
                setTextViewText(R.id.widget_rhythm_streak, streakText)
                setOnClickPendingIntent(R.id.widget_rhythm_root, launch)
            }
            appWidgetManager.updateAppWidget(widgetId, views)
        }
    }
}
