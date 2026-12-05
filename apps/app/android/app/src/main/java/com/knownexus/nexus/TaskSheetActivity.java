package com.knownexus.nexus;

import android.app.Activity;
import android.app.DatePickerDialog;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.text.Editable;
import android.text.TextWatcher;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.widget.Button;
import android.widget.EditText;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Calendar;
import java.util.Random;

/**
 * The Tasks widget's quick sheet, over the home screen (the app does not open):
 *   status mode (a row tapped): the task's title and details, its status buttons, Done, and "Open in NexusMD";
 *   add mode (+): a title, This week / Inbox, a due date and a priority, "Add task", and "More options in NexusMD".
 * Changes are queued (TaskActions) and shown on the widget at once; the app applies them when it next runs.
 */
public class TaskSheetActivity extends Activity {
    static final String EXTRA_MODE = "mode", EXTRA_ID = "taskId";
    static final String MODE_STATUS = "status", MODE_ADD = "add";

    private static final String[] PRIORITIES = { "1 - Critical", "2 - High", "3 - Medium", "4 - Low" };

    private String week = "";      // add mode: 'YYYY-Www' or "" for the Inbox
    private String due = "";
    private String priority = "3 - Medium";

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        setContentView(R.layout.task_sheet);
        findViewById(R.id.task_sheet_root).setOnClickListener(v -> finish()); // a tap above the card closes it
        keepAboveKeyboard();
        Intent intent = getIntent();
        String mode = intent == null ? null : intent.getStringExtra(EXTRA_MODE);
        if (MODE_ADD.equals(mode)) showAdd();
        else showStatus(intent == null ? null : intent.getStringExtra(EXTRA_ID));
    }

    /**
     * Android 15+ draws the window edge to edge for an app targeting it (this one does), so adjustResize no longer moves
     * the sheet: the keyboard would cover the add form. The card is padded up by the keyboard (or the navigation bar)
     * instead. Before Android 11 adjustResize still does it.
     */
    private void keepAboveKeyboard() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return;
        View card = findViewById(R.id.task_sheet_card);
        int base = card.getPaddingBottom();
        findViewById(R.id.task_sheet_root).setOnApplyWindowInsetsListener((v, insets) -> {
            int bottom = insets.getInsets(WindowInsets.Type.ime() | WindowInsets.Type.navigationBars()).bottom;
            card.setPadding(card.getPaddingLeft(), card.getPaddingTop(), card.getPaddingRight(), base + bottom);
            return insets;
        });
    }

    // ── status ───────────────────────────────────────────────────────────────────────────────────

    private void showStatus(String id) {
        JSONObject task = findTask(this, id);
        if (task == null) {
            Toast.makeText(this, "This task has changed — open NexusMD", Toast.LENGTH_SHORT).show();
            finish();
            return;
        }
        ((TextView) findViewById(R.id.task_sheet_title)).setText(task.optString("title"));
        ((TextView) findViewById(R.id.task_sheet_meta)).setText(meta(task));
        String current = task.optString("status", "To Do");
        status(R.id.task_sheet_todo, id, "To Do", current);
        status(R.id.task_sheet_progress, id, "In Progress", current);
        status(R.id.task_sheet_blocked, id, "Blocked", current);
        status(R.id.task_sheet_deferred, id, "Deferred", current);
        findViewById(R.id.task_sheet_done).setOnClickListener(v -> setStatus(id, "Done"));
        findViewById(R.id.task_sheet_open).setOnClickListener(v -> openApp("nexusmd://widget/tasks/open?id=" + Uri.encode(id)));
    }

    private void status(int view, String id, String value, String current) {
        TextView b = findViewById(view);
        b.setBackgroundResource(value.equals(current) ? R.drawable.task_sheet_chip_on : R.drawable.task_sheet_chip);
        b.setOnClickListener(v -> setStatus(id, value));
    }

    private void setStatus(String id, String value) {
        TaskActions.addStatus(this, id, value);
        changed(id);
    }

    /** "P2 · Due 2026-12-04 · W49 · 2/4 steps" from the snapshot item; its status when it has none of those. */
    private static String meta(JSONObject t) {
        StringBuilder b = new StringBuilder();
        String p = t.optString("priority"), due = t.optString("due"), w = t.optString("week"), steps = t.optString("steps");
        if (!p.isEmpty()) b.append('P').append(p.charAt(0));
        if (!due.isEmpty()) b.append(b.length() > 0 ? " · " : "").append("Due ").append(due);
        if (w.matches("\\d{4}-W\\d{2}")) b.append(b.length() > 0 ? " · " : "").append('W').append(w.substring(w.length() - 2).replaceFirst("^0", ""));
        if (!steps.isEmpty()) b.append(b.length() > 0 ? " · " : "").append(steps).append(" steps");
        return b.length() > 0 ? b.toString() : t.optString("status");
    }

    private static JSONObject findTask(Context context, String id) {
        if (id == null) return null;
        try {
            String raw = context.getSharedPreferences(NexusWidgetProvider.PREFS, MODE_PRIVATE).getString(NexusWidgetProvider.KEY_SNAPSHOT, null);
            JSONObject tasks = raw == null ? null : new JSONObject(raw).optJSONObject("tasks");
            JSONArray items = NexusWidgetProvider.array(tasks, "items");
            for (int i = 0; i < items.length(); i++) {
                JSONObject t = items.getJSONObject(i);
                if (id.equals(t.optString("id"))) return t;
            }
        } catch (Exception e) {
            // a snapshot that does not parse has no task to show
        }
        return null;
    }

    // ── add ──────────────────────────────────────────────────────────────────────────────────────

    private void showAdd() {
        ((TextView) findViewById(R.id.task_sheet_title)).setText("New task");
        findViewById(R.id.task_sheet_meta).setVisibility(View.GONE);
        findViewById(R.id.task_sheet_status).setVisibility(View.GONE);
        findViewById(R.id.task_sheet_add).setVisibility(View.VISIBLE);

        Calendar now = TaskFilter.isoNow();
        String thisWeek = TaskFilter.weekKey(now);
        week = thisWeek;
        TextView weekThis = findViewById(R.id.task_sheet_week_this), weekInbox = findViewById(R.id.task_sheet_week_inbox);
        weekThis.setOnClickListener(v -> { week = thisWeek; pick(weekThis, weekInbox); });
        weekInbox.setOnClickListener(v -> { week = ""; pick(weekInbox, weekThis); });
        pick(weekThis, weekInbox);

        TextView today = findViewById(R.id.task_sheet_due_today), tomorrow = findViewById(R.id.task_sheet_due_tomorrow),
            other = findViewById(R.id.task_sheet_due_pick);
        today.setOnClickListener(v -> { due = toggleDue(TaskFilter.ymd(now)); pickDue(today, tomorrow, other); });
        tomorrow.setOnClickListener(v -> {
            Calendar t = (Calendar) now.clone();
            t.add(Calendar.DAY_OF_MONTH, 1);
            due = toggleDue(TaskFilter.ymd(t));
            pickDue(tomorrow, today, other);
        });
        other.setOnClickListener(v -> new DatePickerDialog(this, (dp, y, m, d) -> {
            Calendar c = Calendar.getInstance();
            c.set(y, m, d);
            due = TaskFilter.ymd(c);
            other.setText(due);
            pickDue(other, today, tomorrow);
        }, now.get(Calendar.YEAR), now.get(Calendar.MONTH), now.get(Calendar.DAY_OF_MONTH)).show());

        int[] prios = { R.id.task_sheet_p1, R.id.task_sheet_p2, R.id.task_sheet_p3, R.id.task_sheet_p4 };
        for (int i = 0; i < prios.length; i++) {
            final String value = PRIORITIES[i];
            findViewById(prios[i]).setOnClickListener(v -> { priority = value; highlightPriority(prios); });
        }
        highlightPriority(prios);

        EditText input = findViewById(R.id.task_sheet_input);
        Button add = findViewById(R.id.task_sheet_add_btn);
        add.setEnabled(false);
        add.setAlpha(0.5f);
        input.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int a, int b, int c) { }
            @Override public void onTextChanged(CharSequence s, int a, int b, int c) { }
            @Override public void afterTextChanged(Editable s) {
                boolean ok = s.toString().trim().length() > 0;
                add.setEnabled(ok);
                add.setAlpha(ok ? 1f : 0.5f);
            }
        });
        input.setOnEditorActionListener((v, action, e) -> {
            if (action == EditorInfo.IME_ACTION_DONE && add.isEnabled()) { add.performClick(); return true; }
            return false;
        });
        add.setOnClickListener(v -> addTask(input.getText().toString().trim()));
        findViewById(R.id.task_sheet_more).setOnClickListener(v -> openApp("nexusmd://widget/tasks/new"));

        input.requestFocus();
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_VISIBLE | WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
    }

    private String toggleDue(String value) { return value.equals(due) ? "" : value; }

    private void pick(TextView on, TextView off) {
        on.setBackgroundResource(R.drawable.task_sheet_chip_on);
        off.setBackgroundResource(R.drawable.task_sheet_chip);
    }

    private void pickDue(TextView chosen, TextView a, TextView b) {
        chosen.setBackgroundResource(due.isEmpty() ? R.drawable.task_sheet_chip : R.drawable.task_sheet_chip_on);
        a.setBackgroundResource(R.drawable.task_sheet_chip);
        b.setBackgroundResource(R.drawable.task_sheet_chip);
    }

    private void highlightPriority(int[] views) {
        for (int i = 0; i < views.length; i++) {
            findViewById(views[i]).setBackgroundResource(PRIORITIES[i].equals(priority) ? R.drawable.task_sheet_chip_on : R.drawable.task_sheet_chip);
        }
    }

    private void addTask(String title) {
        if (title.isEmpty()) return;
        String tempId = "w" + System.currentTimeMillis() + Integer.toString(new Random().nextInt(36 * 36 * 36 * 36), 36);
        TaskActions.addTask(this, tempId, title, week, due, priority);
        changed(tempId);
    }

    // ── after a change ───────────────────────────────────────────────────────────────────────────

    /** Redraws the widgets and, when the app is running, tells it to take the queue now. */
    private void changed(String id) {
        NexusWidgetProvider.refreshAll(this);
        HomeWidgetsPlugin.taskDone(id, true); // a hint only: the app takes (and clears) the whole queue
        finish();
    }

    private void openApp(String link) {
        Intent open = new Intent(Intent.ACTION_VIEW, Uri.parse(link));
        open.setClass(this, MainActivity.class);
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        startActivity(open);
        finish();
    }
}
