package com.knownexus.nexus;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Calendar;

/** Open tasks, narrowed by the widget's filter (TaskFilter: Today + overdue, This week, All open, Inbox). */
public class TasksWidgetProvider extends NexusWidgetProvider {
    @Override String kind() { return "tasks"; }
    @Override String title(Context context) { return "Tasks"; }

    @Override
    Content content(JSONObject snapshot) throws Exception { return content(snapshot, new WidgetConfig()); }

    @Override
    Content content(JSONObject snapshot, WidgetConfig cfg) throws Exception {
        Content c = new Content();
        c.addButton = true; // + adds a task, even before the app has pushed anything
        c.label = "open tasks";
        c.labelOne = "open task";
        String filter = TaskFilter.normalise(cfg.taskFilter);
        c.countLabel = TaskFilter.label(filter);
        JSONObject tasks = snapshot.optJSONObject("tasks");
        if (tasks == null) return c;

        // From the phone's clock, so a new day is right before the app runs.
        Calendar now = TaskFilter.isoNow();
        String today = TaskFilter.ymd(now), thisWeek = TaskFilter.weekKey(now);
        String[] bounds = TaskFilter.weekBounds(now);
        String weekStart = bounds[0], weekEnd = bounds[1];

        JSONArray items = array(tasks, "items");
        int shown = 0;
        for (int i = 0; i < items.length(); i++) {
            JSONObject t = items.getJSONObject(i);
            if (!TaskFilter.keep(filter, t.optString("due"), t.optString("week"), today, thisWeek, weekStart, weekEnd)) continue;
            shown++;
            c.counted.add(t.optString("id"));
            String priority = t.optString("priority");
            int level = WidgetLayoutMath.priorityLevel(priority);
            c.add(t.optString("title"), priority, null, t.optString("id"), level, WidgetLayoutMath.priorityLabel(level));
        }
        c.big = String.valueOf(shown);
        c.count = c.countLabel + " · " + shown;
        c.total = shown;
        c.empty = TaskFilter.empty(filter);
        return c;
    }
}
