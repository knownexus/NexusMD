package com.knownexus.nexus;

import java.util.ArrayList;
import java.util.List;

/**
 * The task ids ticked on the Tasks widget and not yet taken by the app, kept in SharedPreferences as a JSON array of plain
 * strings. Plain Java (no org.json, no Android) so it can be compiled and tested off the device. Ids are the snapshot's
 * task ids; one holding a quote or a backslash is never stored.
 */
final class DoneTasks {
    private DoneTasks() { }

    static List<String> ids(String stored) {
        List<String> out = new ArrayList<>();
        if (stored == null) return out;
        String s = stored.trim();
        if (!s.startsWith("[") || !s.endsWith("]")) return out;
        for (String part : s.substring(1, s.length() - 1).split(",")) {
            String p = part.trim();
            if (p.length() >= 2 && p.startsWith("\"") && p.endsWith("\"")) {
                String id = p.substring(1, p.length() - 1);
                if (plain(id) && !out.contains(id)) out.add(id);
            }
        }
        return out;
    }

    static String write(List<String> ids) {
        StringBuilder b = new StringBuilder("[");
        for (int i = 0; i < ids.size(); i++) b.append(i == 0 ? "" : ",").append('"').append(ids.get(i)).append('"');
        return b.append(']').toString();
    }

    /** The stored list with `id` added (ticked) or removed (unticked before the app took it). */
    static String toggle(String stored, String id, boolean checked) {
        List<String> list = ids(stored);
        if (plain(id)) {
            if (checked && !list.contains(id)) list.add(id);
            if (!checked) list.remove(id);
        }
        return write(list);
    }

    private static boolean plain(String id) {
        return id != null && !id.isEmpty() && id.indexOf('"') < 0 && id.indexOf('\\') < 0 && id.indexOf(',') < 0;
    }
}
