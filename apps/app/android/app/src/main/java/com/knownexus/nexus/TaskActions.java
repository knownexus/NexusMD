package com.knownexus.nexus;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.List;

/**
 * What the Tasks widget changed while the app was not there to do it: status changes and quick adds from its sheet
 * (TaskSheetActivity), queued in SharedPreferences until the app takes them (HomeWidgetsPlugin.takeTaskActions), which
 * applies them with applyWidgetActions() in the same order. The stored snapshot is changed at once too, so the widget
 * shows the change before the app runs. Ticks keep their own list (DoneTasks) and are handed over with the queue.
 */
final class TaskActions {
    static final String KEY_TASK_ACTIONS = "taskActions";

    private TaskActions() { }

    /** A task's status set from the sheet. */
    static void addStatus(Context context, String id, String status) {
        try {
            JSONObject a = new JSONObject().put("op", "status").put("id", id).put("status", status);
            append(context, a);
            patchSnapshot(context, a);
        } catch (Exception e) {
            // A change that cannot be written is not queued; the widget still shows the task as it was.
        }
    }

    /** A task added from the sheet; tempId becomes its id in the app. week: 'YYYY-Www' or "" for the Inbox. */
    static void addTask(Context context, String tempId, String title, String week, String due, String priority) {
        try {
            JSONObject a = new JSONObject().put("op", "add").put("tempId", tempId).put("title", title)
                .put("week", week).put("due", due).put("priority", priority);
            append(context, a);
            patchSnapshot(context, a);
        } catch (Exception e) {
            // As above: nothing queued, nothing shown.
        }
    }

    /** The queued actions then the pending ticks (as Done), both forgotten once given. */
    static synchronized JSONArray take(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(NexusWidgetProvider.PREFS, Context.MODE_PRIVATE);
        JSONArray out = read(prefs);
        List<String> ticked = DoneTasks.ids(prefs.getString(NexusWidgetProvider.KEY_DONE, null));
        for (String id : ticked) {
            try { out.put(new JSONObject().put("op", "status").put("id", id).put("status", "Done")); } catch (Exception e) { /* id is plain text */ }
        }
        prefs.edit().remove(KEY_TASK_ACTIONS).remove(NexusWidgetProvider.KEY_DONE).apply();
        return out;
    }

    private static synchronized void append(Context context, JSONObject action) {
        SharedPreferences prefs = context.getSharedPreferences(NexusWidgetProvider.PREFS, Context.MODE_PRIVATE);
        JSONArray queue = read(prefs);
        queue.put(action);
        prefs.edit().putString(KEY_TASK_ACTIONS, queue.toString()).apply();
    }

    private static JSONArray read(SharedPreferences prefs) {
        try {
            String raw = prefs.getString(KEY_TASK_ACTIONS, null);
            return raw == null ? new JSONArray() : new JSONArray(raw);
        } catch (Exception e) {
            return new JSONArray(); // a damaged queue is dropped rather than blocking every later change
        }
    }

    /** The snapshot as the change leaves it: Done takes the task out, another status changes it, an add goes first. */
    static synchronized void patchSnapshot(Context context, JSONObject action) throws Exception {
        SharedPreferences prefs = context.getSharedPreferences(NexusWidgetProvider.PREFS, Context.MODE_PRIVATE);
        String raw = prefs.getString(NexusWidgetProvider.KEY_SNAPSHOT, null);
        JSONObject snapshot = raw == null ? new JSONObject() : new JSONObject(raw);
        JSONObject tasks = snapshot.optJSONObject("tasks");
        if (tasks == null) { tasks = new JSONObject(); snapshot.put("tasks", tasks); }
        JSONArray items = NexusWidgetProvider.array(tasks, "items");
        JSONArray next = new JSONArray();
        String op = action.optString("op");
        if ("add".equals(op)) {
            next.put(new JSONObject().put("id", action.optString("tempId")).put("title", action.optString("title"))
                .put("priority", action.optString("priority")).put("status", "To Do").put("due", action.optString("due"))
                .put("week", action.optString("week")).put("steps", ""));
        }
        String id = action.optString("id");
        for (int i = 0; i < items.length(); i++) {
            JSONObject t = items.getJSONObject(i);
            if ("status".equals(op) && id.equals(t.optString("id"))) {
                if ("Done".equals(action.optString("status"))) continue;
                t.put("status", action.optString("status"));
            }
            next.put(t);
        }
        tasks.put("items", next);
        tasks.put("open", next.length());
        prefs.edit().putString(NexusWidgetProvider.KEY_SNAPSHOT, snapshot.toString()).apply();
    }
}
