package com.knownexus.nexus;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Paint;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.DateFormat;
import java.util.Date;
import java.util.List;

/**
 * Base of the home-screen widgets. What one shows depends on its size (read from the launcher, redrawn when it is resized):
 *   compact (short or narrow): a big number, what it counts and, for Tasks and Notes, a + button;
 *   list: a header (title, count, Git's failed builds, +) and as many divided rows as fit;
 *   large (tall and wide): the list with each task's priority as a labelled pill, and a footer ("Updated", "+n more").
 * Look (theme, opacity, text size, rows, header) comes from the widget's WidgetConfig.
 * Data is the snapshot the page last pushed (HomeWidgetsPlugin). A tap opens nexusmd://widget/<kind>; a row of the Links
 * widget opens nexusmd://widget/link?id=<Home widget id>, + opens nexusmd://widget/<kind>/new; routeWidgetLink() turns
 * them back into navigation. On Android 12+ a Tasks row has a checkbox: ticking it records the task as done (DoneTasks)
 * until the app takes it. A Tasks row and the Tasks + open the quick sheet (TaskSheetActivity) instead of the app.
 */
public abstract class NexusWidgetProvider extends AppWidgetProvider {

    static final String PREFS = "nexus_widgets";
    static final String KEY_SNAPSHOT = "snapshot";
    /** Tasks ticked on a widget and not yet taken by the app (DoneTasks). */
    static final String KEY_DONE = "doneTasks";
    /** Notes ticked on a widget and not yet taken by the app (DoneTasks, same form). */
    static final String KEY_DONE_NOTES = "doneNotes";
    static final String ACTION_TASK_DONE = "com.knownexus.nexus.TASK_DONE";
    static final int ROWS = 8;
    private static final int[] ROW = {
        R.id.widget_row0, R.id.widget_row1, R.id.widget_row2, R.id.widget_row3,
        R.id.widget_row4, R.id.widget_row5, R.id.widget_row6, R.id.widget_row7 };
    private static final int[] ROW_DIV = {
        R.id.widget_row0_div, R.id.widget_row1_div, R.id.widget_row2_div, R.id.widget_row3_div,
        R.id.widget_row4_div, R.id.widget_row5_div, R.id.widget_row6_div, R.id.widget_row7_div };
    private static final int[] ROW_CHECK = {
        R.id.widget_row0_check, R.id.widget_row1_check, R.id.widget_row2_check, R.id.widget_row3_check,
        R.id.widget_row4_check, R.id.widget_row5_check, R.id.widget_row6_check, R.id.widget_row7_check };
    private static final int[] ROW_T = {
        R.id.widget_row0_t, R.id.widget_row1_t, R.id.widget_row2_t, R.id.widget_row3_t,
        R.id.widget_row4_t, R.id.widget_row5_t, R.id.widget_row6_t, R.id.widget_row7_t };
    private static final int[] ROW_DOT = {
        R.id.widget_row0_dot, R.id.widget_row1_dot, R.id.widget_row2_dot, R.id.widget_row3_dot,
        R.id.widget_row4_dot, R.id.widget_row5_dot, R.id.widget_row6_dot, R.id.widget_row7_dot };
    private static final int[] ROW_PILL = {
        R.id.widget_row0_pill, R.id.widget_row1_pill, R.id.widget_row2_pill, R.id.widget_row3_pill,
        R.id.widget_row4_pill, R.id.widget_row5_pill, R.id.widget_row6_pill, R.id.widget_row7_pill };
    private static final int[] ROW_M = {
        R.id.widget_row0_m, R.id.widget_row1_m, R.id.widget_row2_m, R.id.widget_row3_m,
        R.id.widget_row4_m, R.id.widget_row5_m, R.id.widget_row6_m, R.id.widget_row7_m };

    /** The path after nexusmd://widget/: tasks, notes, git or link. */
    abstract String kind();
    abstract String title(Context context);
    /** Fills the content from the snapshot (which may be an empty object). */
    abstract Content content(JSONObject snapshot) throws Exception;

    /** The same for one widget's settings (the Tasks widget's filter); most widgets do not need them. */
    Content content(JSONObject snapshot, WidgetConfig cfg) throws Exception { return content(snapshot); }

    static final class Content {
        String big = "";        // the compact tile's number
        String count = "";      // the header's count ("3 open")
        String empty = "";
        String countLabel = "";  // Tasks: the filter's name, shown before the count ("Today + overdue · 3")
        String label = "", labelOne = ""; // the compact tile's label: "open tasks" / "open task"
        int total = 0;          // everything there is (open tasks, open PRs, notes, links), for "+n more"
        int failed = 0;         // Git: failed builds
        boolean addButton = false; // Tasks, Notes: the + button
        final String[] rows = new String[ROWS];
        final String[] meta = new String[ROWS];      // right-hand text (Links: folder / file / document)
        final String[] rowLinks = new String[ROWS];  // per-row address, or null to use the widget's own
        final String[] ids = new String[ROWS];       // Tasks: the task's id, for its checkbox
        final int[] level = new int[ROWS];           // status level: Tasks priority, Git review state (WidgetLayoutMath)
        final String[] pill = new String[ROWS];      // the status pill's text ("High", "Needs you")
        final boolean[] done = new boolean[ROWS];    // Tasks, Notes: ticked on the widget, not yet taken by the app
        final java.util.List<String> counted = new java.util.ArrayList<>(); // Tasks: every id in the count, drawn or not
        int used = 0;

        void add(String text, String meta, String link) { add(text, meta, link, null, 0, ""); }

        void add(String text, String meta, String link, String id, int level, String pill) {
            if (used < ROWS && text != null && !text.isEmpty()) {
                rows[used] = text;
                this.meta[used] = meta == null ? "" : meta;
                rowLinks[used] = link;
                ids[used] = id == null || id.isEmpty() ? null : id;
                this.level[used] = level;
                this.pill[used] = pill == null ? "" : pill;
                used++;
            }
        }
    }

    private enum Tier { COMPACT, LIST, LARGE }

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        for (int id : ids) draw(context, manager, id);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id, Bundle options) {
        draw(context, manager, id); // resized: pick the layout for the new size
    }

    @Override
    public void onDeleted(Context context, int[] ids) {
        for (int id : ids) WidgetConfig.delete(context, id);
    }

    private void draw(Context context, AppWidgetManager manager, int id) {
        Bundle o = manager.getAppWidgetOptions(id);
        // The smaller of the two reported sizes is what is certainly available in either orientation.
        int w = o == null ? 0 : o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0);
        int h = o == null ? 0 : o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 0);
        manager.updateAppWidget(id, buildViews(context, this, WidgetConfig.load(context, id), w, h));
    }

    private static Tier tierFor(int w, int h) {
        if (w <= 0 || h <= 0) return Tier.LIST; // size unknown (older launchers): the default list
        if (h < 100 || w < 130) return Tier.COMPACT;
        return h >= 220 && w >= 220 ? Tier.LARGE : Tier.LIST;
    }

    private static boolean dark(Context context, WidgetConfig c) {
        if (WidgetConfig.THEME_DARK.equals(c.theme)) return true;
        if (WidgetConfig.THEME_LIGHT.equals(c.theme)) return false;
        return (context.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    }

    /** One widget drawn for `cfg` at w×h dp (the settings screen previews with it too). */
    static RemoteViews buildViews(Context context, NexusWidgetProvider p, WidgetConfig cfg, int w, int h) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        Content c = new Content();
        try {
            String raw = prefs.getString(KEY_SNAPSHOT, null);
            if (raw != null) c = p.content(new JSONObject(raw), cfg);
        } catch (Exception e) {
            c = new Content(); // a snapshot that does not parse draws as empty rather than crashing the launcher
        }
        boolean isTasks = "tasks".equals(p.kind());
        boolean isNotes = "notes".equals(p.kind());
        if (isTasks) markDone(c, DoneTasks.ids(prefs.getString(KEY_DONE, null)), " open");
        if (isNotes) markDone(c, DoneTasks.ids(prefs.getString(KEY_DONE_NOTES, null)), " recent");

        boolean night = dark(context, cfg);
        int bg = night ? 0x1E2228 : 0xFFFFFF;
        // Text colours carry their alpha byte: without FF Android draws them fully transparent.
        int text = night ? 0xFFE8ECF1 : 0xFF1B1F24;
        int muted = night ? 0xFF9AA5B4 : 0xFF5F6B7A;
        int accent = night ? 0xFFD9B85A : 0xFF9A7E22;
        int danger = night ? 0xFFF8A090 : 0xFFA02617;
        int warning = night ? 0xFFEEB056 : 0xFFA85E10;
        int divider = night ? 0x17E8ECF1 : 0x141B1F24;
        int alpha = Math.round(255 * cfg.opacity / 100f);
        // Fixed-colour drawables: the widget's theme need not be the phone's, so values-night cannot choose them.
        int addBg = night ? R.drawable.widget_add_dark : R.drawable.widget_add_light;
        int highBg = night ? R.drawable.widget_pill_high_dark : R.drawable.widget_pill_high_light;
        int mediumBg = night ? R.drawable.widget_pill_medium_dark : R.drawable.widget_pill_medium_light;
        int lowBg = night ? R.drawable.widget_pill_low_dark : R.drawable.widget_pill_low_light;

        Tier tier = tierFor(w, h);
        RemoteViews v = new RemoteViews(context.getPackageName(), tier == Tier.COMPACT ? R.layout.widget_compact : R.layout.widget_list);
        v.setInt(R.id.widget_bg, "setColorFilter", Color.rgb(Color.red(bg), Color.green(bg), Color.blue(bg)));
        v.setInt(R.id.widget_bg, "setImageAlpha", alpha);
        v.setTextViewText(R.id.widget_title, p.title(context));
        v.setTextColor(R.id.widget_title, text);
        float sp = cfg.rowSp();
        v.setOnClickPendingIntent(R.id.widget_root, p.tap(context, p.kind(), 0));

        // The + button (Tasks, Notes), in the header or beside the compact tile's number.
        v.setViewVisibility(R.id.widget_add, c.addButton ? View.VISIBLE : View.GONE);
        if (c.addButton) {
            v.setTextColor(R.id.widget_add, accent);
            v.setInt(R.id.widget_add, "setBackgroundResource", addBg);
            v.setContentDescription(R.id.widget_add, isTasks ? "Add task" : isNotes ? "New note" : "git".equals(p.kind()) ? "Open pull requests" : "Pin a link");
            // Tasks' + opens the quick sheet to add a task over the home screen; the others open the app.
            v.setOnClickPendingIntent(R.id.widget_add, isTasks ? sheet(context, TaskSheetActivity.MODE_ADD, null, 9) : p.tap(context, p.kind() + "/new", 9));
        }

        if (tier == Tier.COMPACT) {
            // The tile carries the tap, so its press shows (the ripple is its background).
            v.setOnClickPendingIntent(R.id.widget_tile, p.tap(context, p.kind(), 0));
            v.setTextViewText(R.id.widget_big, c.big.isEmpty() ? "–" : c.big);
            v.setTextColor(R.id.widget_big, text);
            v.setTextViewTextSize(R.id.widget_big, TypedValue.COMPLEX_UNIT_SP, Math.round(sp * 2.3f));
            v.setTextViewText(R.id.widget_label, "1".equals(c.big) ? c.labelOne : c.label);
            v.setTextColor(R.id.widget_label, text);
            v.setTextViewTextSize(R.id.widget_label, TypedValue.COMPLEX_UNIT_SP, sp - 1);
            boolean failed = c.failed > 0;
            v.setViewVisibility(R.id.widget_sub, failed ? View.VISIBLE : View.GONE);
            if (failed) {
                v.setTextViewText(R.id.widget_sub, c.failed + " build failed");
                v.setTextColor(R.id.widget_sub, danger);
                v.setTextViewTextSize(R.id.widget_sub, TypedValue.COMPLEX_UNIT_SP, sp - 2);
            }
            return v;
        }

        // Header: title, count, Git's failed builds, +.
        v.setViewVisibility(R.id.widget_header, cfg.showHeader ? View.VISIBLE : View.GONE);
        v.setTextViewTextSize(R.id.widget_title, TypedValue.COMPLEX_UNIT_SP, sp + 3);
        v.setTextViewText(R.id.widget_count, c.count);
        v.setTextColor(R.id.widget_count, muted);
        v.setTextViewTextSize(R.id.widget_count, TypedValue.COMPLEX_UNIT_SP, sp);
        v.setViewVisibility(R.id.widget_failed, c.failed > 0 ? View.VISIBLE : View.GONE);
        if (c.failed > 0) {
            v.setTextViewText(R.id.widget_failed, c.failed + " failed");
            v.setTextColor(R.id.widget_failed, danger);
            v.setTextViewTextSize(R.id.widget_failed, TypedValue.COMPLEX_UNIT_SP, sp - 1);
            v.setInt(R.id.widget_failed, "setBackgroundResource", highBg);
        }

        boolean large = tier == Tier.LARGE;
        // Rows are sized from code on Android 12+; before that they keep the layout's 40dp.
        int rowDp = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? WidgetLayoutMath.rowDp(sp) : 40;
        int show = WidgetLayoutMath.rowsThatFit(h, cfg.showHeader, large, rowDp, cfg.maxRows, c.used);

        v.setTextViewText(R.id.widget_empty, c.empty.isEmpty() ? "Open NexusMD to load this." : c.empty);
        v.setTextColor(R.id.widget_empty, muted);
        v.setTextViewTextSize(R.id.widget_empty, TypedValue.COMPLEX_UNIT_SP, sp);
        v.setViewVisibility(R.id.widget_empty, c.used == 0 ? View.VISIBLE : View.GONE);

        boolean checkable = (isTasks || isNotes) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S;

        for (int i = 0; i < ROWS; i++) {
            if (i >= show) {
                v.setViewVisibility(ROW[i], View.GONE);
                v.setViewVisibility(ROW_DIV[i], View.GONE);
                continue;
            }
            v.setViewVisibility(ROW[i], View.VISIBLE);
            v.setViewVisibility(ROW_DIV[i], i > 0 ? View.VISIBLE : View.GONE);
            v.setInt(ROW_DIV[i], "setBackgroundColor", divider);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                v.setViewLayoutHeight(ROW[i], rowDp, TypedValue.COMPLEX_UNIT_DIP);
            }

            boolean done = c.done[i];
            int titleColor = done ? muted : text;
            v.setTextViewText(ROW_T[i], c.rows[i]);
            v.setTextColor(ROW_T[i], titleColor);
            v.setTextViewTextSize(ROW_T[i], TypedValue.COMPLEX_UNIT_SP, sp + 1);
            v.setInt(ROW_T[i], "setPaintFlags", done ? Paint.STRIKE_THRU_TEXT_FLAG | Paint.ANTI_ALIAS_FLAG : Paint.ANTI_ALIAS_FLAG);

            if (checkable && c.ids[i] != null) {
                v.setViewVisibility(ROW_CHECK[i], View.VISIBLE);
                v.setInt(ROW_CHECK[i], "setButtonDrawable", night ? R.drawable.widget_check_dark : R.drawable.widget_check_light);
                v.setCompoundButtonChecked(ROW_CHECK[i], done);
                // These rows are not a collection, so each checkbox has its own broadcast with its task id. It is mutable
                // because Android adds the new checked state (EXTRA_CHECKED) to it.
                Intent tick = new Intent(context, TaskTickReceiver.class).setAction(ACTION_TASK_DONE)
                    .putExtra("id", c.ids[i]).putExtra("kind", p.kind());
                PendingIntent onTick = PendingIntent.getBroadcast(context, (isTasks ? 100 : 120) + i, tick, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_MUTABLE);
                v.setOnCheckedChangeResponse(ROW_CHECK[i], RemoteViews.RemoteResponse.fromPendingIntent(onTick));
            } else {
                v.setViewVisibility(ROW_CHECK[i], View.GONE);
            }

            // Status: Tasks' priority as a dot (list) or a labelled pill (large); Git's review state as a pill at both sizes.
            // Trailing text: Links' kind (folder / file / document), Notes' age.
            int level = c.level[i];
            int levelText = level == 3 ? danger : level == 2 ? warning : muted;
            boolean dot = level > 0 && isTasks && !large;
            boolean pill = level > 0 && !c.pill[i].isEmpty() && (large || !isTasks);
            v.setViewVisibility(ROW_DOT[i], dot ? View.VISIBLE : View.GONE);
            if (dot) v.setInt(ROW_DOT[i], "setColorFilter", levelText);
            v.setViewVisibility(ROW_PILL[i], pill ? View.VISIBLE : View.GONE);
            if (pill) {
                v.setTextViewText(ROW_PILL[i], c.pill[i]);
                v.setTextColor(ROW_PILL[i], levelText);
                v.setTextViewTextSize(ROW_PILL[i], TypedValue.COMPLEX_UNIT_SP, sp - 1);
                v.setInt(ROW_PILL[i], "setBackgroundResource", level == 3 ? highBg : level == 2 ? mediumBg : lowBg);
            }
            boolean meta = !isTasks && !c.meta[i].isEmpty();
            v.setViewVisibility(ROW_M[i], meta ? View.VISIBLE : View.GONE);
            if (meta) {
                v.setTextViewText(ROW_M[i], c.meta[i]);
                v.setTextColor(ROW_M[i], muted);
                v.setTextViewTextSize(ROW_M[i], TypedValue.COMPLEX_UNIT_SP, sp - 1);
            }
            // A task row opens the quick sheet (set its status, or open it in the app); other rows open the app.
            if (isTasks && c.ids[i] != null) v.setOnClickPendingIntent(ROW[i], sheet(context, TaskSheetActivity.MODE_STATUS, c.ids[i], 10 + i));
            else v.setOnClickPendingIntent(ROW[i], p.tap(context, c.rowLinks[i] != null ? c.rowLinks[i] : p.kind(), 10 + i));
        }

        // Footer (large): when the data was pushed, and how many rows are not shown or a way in.
        v.setViewVisibility(R.id.widget_footer, large ? View.VISIBLE : View.GONE);
        if (large) {
            long at = updatedAt(context);
            v.setTextViewText(R.id.widget_updated, at > 0 ? "Updated " + DateFormat.getTimeInstance(DateFormat.SHORT).format(new Date(at)) : "");
            v.setTextColor(R.id.widget_updated, muted);
            v.setTextViewTextSize(R.id.widget_updated, TypedValue.COMPLEX_UNIT_SP, sp - 1);
            v.setTextViewText(R.id.widget_more, WidgetLayoutMath.moreLabel(c.total, show));
            v.setTextColor(R.id.widget_more, accent);
            v.setTextViewTextSize(R.id.widget_more, TypedValue.COMPLEX_UNIT_SP, sp - 1);
            v.setOnClickPendingIntent(R.id.widget_more, p.tap(context, p.kind(), 8));
        }
        return v;
    }

    /** Tasks and notes ticked on a widget show as done at once, and leave the count, until the app takes them. */
    private static void markDone(Content c, List<String> pending, String countSuffix) {
        if (pending.isEmpty()) return;
        int ticked = 0;
        for (int i = 0; i < c.used; i++) {
            if (c.ids[i] != null && pending.contains(c.ids[i])) { c.done[i] = true; ticked++; }
        }
        // Tasks count every task under the filter, so ticks are counted against all of them, not only the rows drawn.
        if (!c.counted.isEmpty()) {
            ticked = 0;
            for (String id : pending) if (c.counted.contains(id)) ticked++;
        }
        if (ticked == 0) return;
        int open = Math.max(0, c.total - ticked);
        c.total = open;
        c.big = String.valueOf(open);
        c.count = c.countLabel.isEmpty() ? open + countSuffix : c.countLabel + " · " + open;
    }

    private static long updatedAt(Context context) {
        try {
            String raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_SNAPSHOT, null);
            return raw == null ? 0 : new JSONObject(raw).optLong("updatedAt", 0);
        } catch (Exception e) {
            return 0;
        }
    }

    PendingIntent tap(Context context, String path, int slot) {
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse("nexusmd://widget/" + path));
        intent.setClass(context, MainActivity.class);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        // One request code per kind and slot, so the system does not hand one widget another's intent.
        int code = (kind().hashCode() & 0xffff) * 16 + slot;
        return PendingIntent.getActivity(context, code, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** Opens the Tasks quick sheet (TaskSheetActivity) for one task (status) or to add one (add). */
    static PendingIntent sheet(Context context, String mode, String taskId, int slot) {
        Intent intent = new Intent(context, TaskSheetActivity.class)
            .putExtra(TaskSheetActivity.EXTRA_MODE, mode)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        if (taskId != null) intent.putExtra(TaskSheetActivity.EXTRA_ID, taskId);
        // Extras are not part of a PendingIntent's identity, so the data names the task: otherwise row i of every Tasks
        // widget would share one PendingIntent and could open another widget's task.
        intent.setData(Uri.parse("nexusmd://sheet/" + mode + "/" + (taskId == null ? "" : Uri.encode(taskId))));
        return PendingIntent.getActivity(context, 200 + slot, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** Redraws every placed widget of every kind. */
    static void refreshAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        Class<?>[] kinds = { TasksWidgetProvider.class, NotesWidgetProvider.class, GitWidgetProvider.class, LinksWidgetProvider.class };
        for (Class<?> k : kinds) {
            int[] ids = manager.getAppWidgetIds(new ComponentName(context, k));
            if (ids.length == 0) continue;
            Intent update = new Intent(AppWidgetManager.ACTION_APPWIDGET_UPDATE);
            update.setClass(context, k);
            update.putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids);
            context.sendBroadcast(update);
        }
    }

    static JSONArray array(JSONObject o, String key) {
        JSONArray a = o == null ? null : o.optJSONArray(key);
        return a == null ? new JSONArray() : a;
    }
}
