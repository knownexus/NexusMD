package com.knownexus.nexus;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProviderInfo;
import android.content.Intent;
import android.graphics.Typeface;
import android.os.Bundle;
import android.view.View;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.RemoteViews;
import android.widget.SeekBar;
import android.widget.Switch;
import android.widget.TextView;

/**
 * Settings for one home-screen widget: theme, background opacity, text size, how many rows, and the header. Shown when a
 * widget is added and again from the launcher's widget settings (the widgets are "reconfigurable"). Full screen
 * (widget_config.xml), with a live preview drawn by the same code as the widget (NexusWidgetProvider.buildViews), redrawn on
 * every change. Nothing is saved until "Add widget" / "Save"; Cancel leaves a newly added widget unplaced.
 */
public class WidgetConfigActivity extends Activity {

    private int widgetId = AppWidgetManager.INVALID_APPWIDGET_ID;
    private WidgetConfig config;
    private NexusWidgetProvider provider;
    private FrameLayout preview;
    private TextView opacityValue;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        setResult(RESULT_CANCELED); // backing out leaves a newly added widget unplaced
        Intent intent = getIntent();
        if (intent != null && intent.getExtras() != null) {
            widgetId = intent.getExtras().getInt(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        }
        if (widgetId == AppWidgetManager.INVALID_APPWIDGET_ID) { finish(); return; }
        // A widget configured before has its settings saved; a new one does not (yet).
        boolean reconfigure = getSharedPreferences(WidgetConfig.PREFS, MODE_PRIVATE).contains(widgetId + ".theme");
        config = WidgetConfig.load(this, widgetId);
        provider = providerFor(AppWidgetManager.getInstance(this).getAppWidgetInfo(widgetId));

        setContentView(R.layout.widget_config);
        preview = findViewById(R.id.config_preview_host);
        opacityValue = findViewById(R.id.config_opacity_value);
        ((TextView) findViewById(R.id.config_title)).setText(provider.title(this) + " widget");
        findViewById(R.id.config_cancel).setOnClickListener(v -> finish());
        Button save = findViewById(R.id.config_save);
        save.setText(reconfigure ? "Save" : "Add widget");
        save.setOnClickListener(v -> finishWithResult());

        segments(R.id.config_theme, new Object[] { WidgetConfig.THEME_SYSTEM, WidgetConfig.THEME_LIGHT, WidgetConfig.THEME_DARK },
            config.theme, v -> config.theme = (String) v);
        segments(R.id.config_text, new Object[] { WidgetConfig.TEXT_SMALL, WidgetConfig.TEXT_MEDIUM, WidgetConfig.TEXT_LARGE },
            config.textSize, v -> config.textSize = (Integer) v);
        segments(R.id.config_rows, new Object[] { 0, 3, 5, 8 }, config.maxRows, v -> config.maxRows = (Integer) v);
        // Tasks only: which open tasks the widget lists.
        boolean tasks = provider instanceof TasksWidgetProvider;
        findViewById(R.id.config_filter_row).setVisibility(tasks ? View.VISIBLE : View.GONE);
        if (tasks) segments(R.id.config_filter, TaskFilter.IDS, config.taskFilter, v -> config.taskFilter = (String) v);

        SeekBar opacity = findViewById(R.id.config_opacity);
        opacity.setMax(16); // 20..100 % in steps of 5
        opacity.setProgress((config.opacity - 20) / 5);
        opacity.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override public void onProgressChanged(SeekBar s, int p, boolean fromUser) { config.opacity = 20 + p * 5; render(); }
            @Override public void onStartTrackingTouch(SeekBar s) { }
            @Override public void onStopTrackingTouch(SeekBar s) { }
        });

        Switch header = findViewById(R.id.config_header);
        header.setChecked(config.showHeader);
        header.setOnCheckedChangeListener((b, on) -> { config.showHeader = on; render(); });

        render();
    }

    /** Re-draws the widget, as the provider does, into the preview at the list size. */
    private void render() {
        opacityValue.setText(config.opacity + "%");
        RemoteViews views = NexusWidgetProvider.buildViews(this, provider, config, 250, 200);
        preview.removeAllViews();
        preview.addView(views.apply(this, preview));
    }

    private static NexusWidgetProvider providerFor(AppWidgetProviderInfo info) {
        String cls = info == null || info.provider == null ? "" : info.provider.getClassName();
        if (cls.endsWith("NotesWidgetProvider")) return new NotesWidgetProvider();
        if (cls.endsWith("GitWidgetProvider")) return new GitWidgetProvider();
        if (cls.endsWith("LinksWidgetProvider")) return new LinksWidgetProvider();
        return new TasksWidgetProvider();
    }

    private interface Pick { void on(Object value); }

    /** A segmented control: the child TextViews of `group` in order, one per value; the chosen one is highlighted. */
    private void segments(int group, Object[] values, Object current, Pick pick) {
        LinearLayout g = findViewById(group);
        for (int i = 0; i < g.getChildCount() && i < values.length; i++) {
            final Object value = values[i];
            g.getChildAt(i).setOnClickListener(v -> { pick.on(value); highlight(g, values, value); render(); });
        }
        highlight(g, values, current);
    }

    private void highlight(LinearLayout g, Object[] values, Object chosen) {
        float density = getResources().getDisplayMetrics().density;
        for (int i = 0; i < g.getChildCount() && i < values.length; i++) {
            TextView seg = (TextView) g.getChildAt(i);
            boolean on = values[i].equals(chosen);
            seg.setBackgroundResource(on ? R.drawable.config_segment_on : 0);
            seg.setTextColor(on ? 0xFF2C2618 : 0xFF76705E);
            seg.setTypeface(Typeface.create("sans-serif-medium", on ? Typeface.BOLD : Typeface.NORMAL));
            seg.setElevation(on ? 1f * density : 0f);
        }
    }

    private void finishWithResult() {
        config.save(this, widgetId);
        AppWidgetManager manager = AppWidgetManager.getInstance(this);
        AppWidgetProviderInfo info = manager.getAppWidgetInfo(widgetId);
        if (info != null) {
            Intent update = new Intent(AppWidgetManager.ACTION_APPWIDGET_UPDATE);
            update.setComponent(info.provider);
            update.putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, new int[] { widgetId });
            sendBroadcast(update);
        }
        Intent result = new Intent();
        result.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId);
        setResult(RESULT_OK, result);
        finish();
    }
}
