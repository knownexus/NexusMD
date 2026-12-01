package com.knownexus.nexus;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

/** Open pull requests and failed builds. */
public class GitWidgetProvider extends NexusWidgetProvider {
    @Override String kind() { return "git"; }
    @Override String title(Context context) { return "Git"; }

    @Override
    Content content(JSONObject snapshot) throws Exception {
        Content c = new Content();
        c.addButton = true; // + opens the pull requests (a PR is not made on the phone)
        c.label = "open PRs";
        c.labelOne = "open PR";
        JSONObject git = snapshot.optJSONObject("git");
        if (git == null) return c;
        int prs = git.optInt("openPrs", 0);
        c.failed = git.optInt("failedBuilds", 0); // shown as its own chip, not in the count
        c.big = String.valueOf(prs);
        c.count = prs + " PRs";
        c.total = prs;
        c.empty = "No open pull requests.";
        JSONArray items = array(git, "items");
        for (int i = 0; i < items.length(); i++) {
            JSONObject pr = items.getJSONObject(i);
            String state = pr.optString("state");
            c.add(pr.optString("title"), "", null, pr.optString("id"), WidgetLayoutMath.prLevel(state), WidgetLayoutMath.prLabel(state));
        }
        return c;
    }
}
