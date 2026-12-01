package com.knownexus.nexus;

import android.content.Context;
import android.util.AttributeSet;
import android.view.MotionEvent;
import android.widget.FrameLayout;

/**
 * Holds the widget settings screen's live preview. The preview is the real widget, with its real taps (open the app, +,
 * tick a task), so every touch stops here: the preview only shows how the widget will look.
 */
public class PreviewFrame extends FrameLayout {
    public PreviewFrame(Context context) { super(context); }
    public PreviewFrame(Context context, AttributeSet attrs) { super(context, attrs); }

    @Override
    public boolean onInterceptTouchEvent(MotionEvent e) {
        return true;
    }

    @Override
    @SuppressWarnings("ClickableViewAccessibility")
    public boolean onTouchEvent(MotionEvent e) {
        return true;
    }
}
