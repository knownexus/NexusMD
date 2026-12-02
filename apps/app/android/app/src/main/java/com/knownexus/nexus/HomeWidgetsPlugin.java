package com.knownexus.nexus;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.Collections;
import java.util.List;

/**
 * The page's side of the home-screen widgets: it hands over the snapshot (tasks, notes, git status, links) the widgets
 * draw, which is kept in SharedPreferences so the widgets work while the app is closed, then asks them to redraw.
 * Keep the shape in step with buildWidgetSnapshot() in home-screen-widgets.js.
 */
@CapacitorPlugin(name = "HomeWidgets")
public class HomeWidgetsPlugin extends Plugin {

    // A snapshot is a few KB; anything bigger is not one of ours.
    private static final int MAX_CHARS = 64 * 1024;

    // The plugin while the app is running, so a tick on the widget reaches the page at once.
    private static volatile HomeWidgetsPlugin running;

    @Override
    public void load() { running = this; }

    /** A task was ticked on the widget: the page, when open, hears it at once (it also takes the ticks on start/resume). */
    static void taskDone(String id, boolean checked) {
        HomeWidgetsPlugin p = running;
        if (p == null || !checked || id == null) return;
        JSObject e = new JSObject();
        e.put("ids", new JSArray(Collections.singletonList(id)));
        p.notifyListeners("widgetTaskDone", e);
    }

    /**
     * The link the app was launched with (a widget tapped while it was closed), once: cleared from the activity's intent
     * once given, so a page reload does not act on it again, and never given for a relaunch from Recents, whose intent is
     * the original tap's.
     */
    @PluginMethod
    public void takeLaunchLink(PluginCall call) {
        JSObject r = new JSObject();
        Activity activity = getActivity();
        Intent intent = activity == null ? null : activity.getIntent();
        if (intent != null && intent.getData() != null) {
            boolean fromRecents = (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0;
            if (!fromRecents) r.put("url", intent.getData().toString());
            activity.setIntent(new Intent(intent).setData(null));
        }
        call.resolve(r);
    }

    /** The note ids ticked on the Notes widget since the last call; they are forgotten once given. */
    @PluginMethod
    public void takeDoneNotes(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(NexusWidgetProvider.PREFS, Context.MODE_PRIVATE);
        List<String> ids = DoneTasks.ids(prefs.getString(NexusWidgetProvider.KEY_DONE_NOTES, null));
        prefs.edit().remove(NexusWidgetProvider.KEY_DONE_NOTES).apply();
        JSObject r = new JSObject();
        r.put("ids", new JSArray(ids));
        call.resolve(r);
    }

    /**
     * What the Tasks widget changed since the last call (its sheet's status changes and quick adds, then its ticks as Done),
     * forgotten once given. The page applies them in order (applyWidgetActions).
     */
    @PluginMethod
    public void takeTaskActions(PluginCall call) {
        JSObject r = new JSObject();
        try {
            r.put("actions", new JSArray(TaskActions.take(getContext()).toString()));
        } catch (Exception e) {
            r.put("actions", new JSArray());
        }
        call.resolve(r);
    }

    /** The task ids ticked on the widget since the last call; they are forgotten once given (kept for an older page). */
    @PluginMethod
    public void takeDoneTasks(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(NexusWidgetProvider.PREFS, Context.MODE_PRIVATE);
        List<String> ids = DoneTasks.ids(prefs.getString(NexusWidgetProvider.KEY_DONE, null));
        prefs.edit().remove(NexusWidgetProvider.KEY_DONE).apply();
        JSObject r = new JSObject();
        r.put("ids", new JSArray(ids));
        call.resolve(r);
    }

    @PluginMethod
    public void setSnapshot(PluginCall call) {
        String json = call.getString("json");
        if (json == null || json.length() > MAX_CHARS) {
            call.reject("The widget snapshot is missing or too large.");
            return;
        }
        Context context = getContext();
        context.getSharedPreferences(NexusWidgetProvider.PREFS, Context.MODE_PRIVATE)
            .edit().putString(NexusWidgetProvider.KEY_SNAPSHOT, json).apply();
        NexusWidgetProvider.refreshAll(context);
        call.resolve();
    }
}
