package com.knownexus.nexus;

/**
 * The Tasks widget's filter, chosen per widget in its settings: which open tasks of the snapshot it lists. Plain Java (no
 * Android) so it can be compiled and tested off the device. Keep the rules and labels in step with widget-task-filter.js.
 */
final class TaskFilter {
    static final String TODAY = "today", WEEK = "week", OPEN = "open", INBOX = "inbox";
    static final String[] IDS = { TODAY, WEEK, OPEN, INBOX };

    private TaskFilter() { }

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
