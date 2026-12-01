package com.knownexus.nexus;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.widget.RemoteViews;

/**
 * A task's or note's checkbox ticked (or unticked) on the Tasks or Notes widget (Android 12+): kept as pending until the app takes it, told to
 * the app at once when it is open, and every Tasks widget redraws with it. Not exported: only this app's own widget
 * PendingIntents reach it, so no other app can mark tasks done.
 */
public class TaskTickReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (!NexusWidgetProvider.ACTION_TASK_DONE.equals(intent.getAction())) return;
        String id = intent.getStringExtra("id");
        String kind = intent.getStringExtra("kind");
        boolean checked = intent.getBooleanExtra(RemoteViews.EXTRA_CHECKED, true);
        // Tasks and notes each keep their own pending list.
        String key = "notes".equals(kind) ? NexusWidgetProvider.KEY_DONE_NOTES : NexusWidgetProvider.KEY_DONE;
        SharedPreferences prefs = context.getSharedPreferences(NexusWidgetProvider.PREFS, Context.MODE_PRIVATE);
        prefs.edit().putString(key, DoneTasks.toggle(prefs.getString(key, null), id, checked)).apply();
        HomeWidgetsPlugin.taskDone(id, checked);
        NexusWidgetProvider.refreshAll(context);
    }
}
