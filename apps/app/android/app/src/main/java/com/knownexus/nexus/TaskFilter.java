package com.knownexus.nexus;

import java.util.Calendar;
import java.util.Locale;

/**
 * The Tasks widget's filter, chosen per widget in its settings: which open tasks of the snapshot it lists. Plain Java (no
 * Android) so it can be compiled and tested off the device. Keep the rules and labels in step with widget-task-filter.js.
 */
final class TaskFilter {
    static final String TODAY = "today", WEEK = "week", OPEN = "open", INBOX = "inbox";
    static final String[] IDS = { TODAY, WEEK, OPEN, INBOX };

    private TaskFilter() { }

    /** Now, read as ISO weeks: Monday first, week 1 holds 4 January (as the page's weekKey). */
    static Calendar isoNow() {
        Calendar now = Calendar.getInstance();
        now.setFirstDayOfWeek(Calendar.MONDAY);
        now.setMinimalDaysInFirstWeek(4);
        return now;
    }

    static String ymd(Calendar d) {
        return String.format(Locale.US, "%04d-%02d-%02d", d.get(Calendar.YEAR), d.get(Calendar.MONTH) + 1, d.get(Calendar.DAY_OF_MONTH));
    }

    /** 'YYYY-Www' of an isoNow() date. */
    static String weekKey(Calendar d) {
        return String.format(Locale.US, "%d-W%02d", d.getWeekYear(), d.get(Calendar.WEEK_OF_YEAR));
    }

    /** The Monday and the Sunday ('YYYY-MM-DD') of an isoNow() date's week. */
    static String[] weekBounds(Calendar d) {
        Calendar monday = (Calendar) d.clone();
        monday.set(Calendar.DAY_OF_WEEK, Calendar.MONDAY);
        Calendar sunday = (Calendar) monday.clone();
        sunday.add(Calendar.DAY_OF_MONTH, 6);
        return new String[] { ymd(monday), ymd(sunday) };
    }

    /** A known filter id; anything else is "today". */
    static String normalise(String filter) {
        for (String id : IDS) if (id.equals(filter)) return id;
        return TODAY;
    }

    /** The header's name for a filter. */
    static String label(String filter) {
        switch (normalise(filter)) {
            case WEEK: return "This week";
            case OPEN: return "All open";
            case INBOX: return "Inbox";
            default: return "Today + overdue";
        }
    }

    /** What the list says when nothing is left under a filter. */
    static String empty(String filter) {
        switch (normalise(filter)) {
            case WEEK: return "Nothing left this week.";
            case OPEN: return "Nothing to do.";
            case INBOX: return "The Inbox is empty.";
            default: return "Nothing due today.";
        }
    }

    /**
     * Whether a task (its due date 'YYYY-MM-DD' and week 'YYYY-Www', either empty) is listed. today, thisWeek, weekStart and
     * weekEnd come from the phone's clock, so the widget is right on a new day before the app has run.
     */
    static boolean keep(String filter, String due, String week, String today, String thisWeek, String weekStart, String weekEnd) {
        String d = due == null ? "" : due, w = week == null ? "" : week;
        switch (normalise(filter)) {
            case WEEK: return w.equals(thisWeek) || (!d.isEmpty() && d.compareTo(weekStart) >= 0 && d.compareTo(weekEnd) <= 0);
            case OPEN: return true;
            case INBOX: return w.isEmpty();
            default: return !d.isEmpty() && d.compareTo(today) <= 0;
        }
    }
}
