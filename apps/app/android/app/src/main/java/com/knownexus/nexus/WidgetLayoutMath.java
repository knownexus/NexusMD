package com.knownexus.nexus;

/** The widgets' layout arithmetic and labels, kept free of Android classes so it can be compiled and tested off the device. */
final class WidgetLayoutMath {
    private WidgetLayoutMath() { }

    /** A row's height in dp for the row text size: 36 / 40 / 48 for 11 / 13 / 16 sp. */
    static int rowDp(float sp) { return sp <= 11f ? 36 : sp >= 16f ? 48 : 40; }

    /**
     * How many rows of `rowDp` show (with the 1dp divider between two rows): what fits under the header and over the footer,
     * capped by the setting (0 = as many) and the items.
     */
    static int rowsThatFit(int h, boolean header, boolean large, int rowDp, int maxRows, int items) {
        int room = h - 24 - (header ? 40 : 0) - (large ? 28 : 0);
        // n rows take n * rowDp + (n - 1) dividers.
        int fit = h <= 0 ? 5 : Math.max(1, (room + 1) / (rowDp + 1));
        int cap = maxRows > 0 ? maxRows : 8;
        return Math.max(0, Math.min(Math.min(fit, cap), Math.min(items, 8)));
    }

    /** 3 high (Critical, High), 2 medium, 1 low, 0 none, from the planner's "1 - Critical" … "4 - Low". */
    static int priorityLevel(String p) {
        if (p == null) return 0;
        String s = p.toLowerCase();
        if (s.contains("critical") || s.contains("high")) return 3;
        if (s.contains("medium")) return 2;
        if (s.contains("low")) return 1;
        return 0;
    }

    static String priorityLabel(int level) { return level == 3 ? "High" : level == 2 ? "Medium" : level == 1 ? "Low" : ""; }

    /** How long ago a note changed: "now", "5m", "3h", "2d", "3w"; "" without a date. A future date reads as "now". */
    static String ageLabel(long nowMs, long thenMs) {
        if (thenMs <= 0) return "";
        long s = Math.max(0, (nowMs - thenMs) / 1000);
        if (s < 60) return "now";
        if (s < 3600) return (s / 60) + "m";
        if (s < 86400) return (s / 3600) + "h";
        if (s < 7 * 86400) return (s / 86400) + "d";
        return (s / (7 * 86400)) + "w";
    }

    /** A PR's review state as a pill level (as priorityLevel): 2 needs you (warning), 3 changes (danger), 1 approved (muted). */
    static int prLevel(String state) {
        if ("needs".equals(state)) return 2;
        if ("changes".equals(state)) return 3;
        if ("approved".equals(state)) return 1;
        return 0;
    }

    static String prLabel(String state) {
        if ("needs".equals(state)) return "Needs you";
        if ("changes".equals(state)) return "Changes";
        if ("approved".equals(state)) return "Approved";
        return "";
    }

    /** The large tier's footer link: how many are not shown, or a way to open the view. */
    static String moreLabel(int total, int shown) { return total > shown ? "+" + (total - shown) + " more" : "Open ›"; }
}
