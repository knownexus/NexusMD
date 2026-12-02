package com.knownexus.nexus;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Calendar;
import java.util.Locale;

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

        // From the phone's clock (ISO weeks: Monday first, week 1 holds 4 January), so a new day is right before the app runs.
        Calendar now = Calendar.getInstance();
        now.setFirstDayOfWeek(Calendar.MONDAY);
        now.setMinimalDaysInFirstWeek(4);
        String today = ymd(now);
        String thisWeek = String.format(Locale.US, "%d-W%02d", now.getWeekYear(), now.get(Calendar.WEEK_OF_YEAR));
        Calendar monday = (Calendar) now.clone();
        monday.set(Calendar.DAY_OF_WEEK, Calendar.MONDAY);
        Calendar sunday = (Calendar) monday.clone();
        sunday.add(Calendar.DAY_OF_MONTH, 6);
        String weekStart = ymd(monday), weekEnd = ymd(sunday);

        JSONArray items = array(tasks, "items");
        int shown = 0;
        for (int i = 0; i < items.length(); i++) {
            JSONObject t = items.getJSONObject(i);
            if (!TaskFilter.keep(filter, t.optString("due"), t.optString("week"), today, thisWeek, weekStart, weekEnd)) continue;
            shown++;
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

    private static String ymd(Calendar d) {
        return String.format(Locale.US, "%04d-%02d-%02d", d.get(Calendar.YEAR), d.get(Calendar.MONTH) + 1, d.get(Calendar.DAY_OF_MONTH));
    }
}
