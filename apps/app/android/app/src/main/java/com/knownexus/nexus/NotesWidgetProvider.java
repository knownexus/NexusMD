package com.knownexus.nexus;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

/** Recent notes (confidential ones are never in the snapshot). */
public class NotesWidgetProvider extends NexusWidgetProvider {
    @Override String kind() { return "notes"; }
    @Override String title(Context context) { return "Notes"; }

    @Override
    Content content(JSONObject snapshot) throws Exception {
        Content c = new Content();
        c.addButton = true; // + starts a note, even before the app has pushed anything
        c.label = "recent notes";
        c.labelOne = "recent note";
        JSONObject notes = snapshot.optJSONObject("notes");
        if (notes == null) return c;
        c.empty = "No notes yet.";
        JSONArray items = array(notes, "items");
        c.big = String.valueOf(items.length());
        c.count = items.length() + " recent";
        c.total = items.length();
        long now = System.currentTimeMillis();
        for (int i = 0; i < items.length(); i++) {
            JSONObject n = items.getJSONObject(i);
            c.add(n.optString("title"), WidgetLayoutMath.ageLabel(now, n.optLong("updatedAt", 0)), null, n.optString("id"), 0, "");
        }
        return c;
    }
}
