package com.knownexus.nexus;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

/** Open planner tasks. */
public class TasksWidgetProvider extends NexusWidgetProvider {
    @Override String kind() { return "tasks"; }
    @Override String title(Context context) { return "Tasks"; }

    @Override
    Content content(JSONObject snapshot) throws Exception {
        Content c = new Content();
        c.addButton = true; // + adds a task, even before the app has pushed anything
        c.label = "open tasks";
        c.labelOne = "open task";
        JSONObject tasks = snapshot.optJSONObject("tasks");
        if (tasks == null) return c;
        int open = tasks.optInt("open", 0);
        c.big = String.valueOf(open);
        c.count = open + " open";
        c.total = open;
        c.empty = "Nothing to do.";
        JSONArray items = array(tasks, "items");
        for (int i = 0; i < items.length(); i++) {
            JSONObject t = items.getJSONObject(i);
            String priority = t.optString("priority");
            int level = WidgetLayoutMath.priorityLevel(priority);
            c.add(t.optString("title"), priority, null, t.optString("id"), level, WidgetLayoutMath.priorityLabel(level));
        }
        return c;
    }
}
