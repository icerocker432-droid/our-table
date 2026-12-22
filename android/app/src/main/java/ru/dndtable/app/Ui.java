package ru.dndtable.app;

import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.util.TypedValue;
import android.view.Gravity;
import android.widget.Button;
import android.widget.TextView;

/** Small view helpers so the shell matches the dark-and-gold palette of the web client. */
final class Ui {
    private static final int RIPPLE = 0x33FFFFFF;

    private Ui() {}

    static int dp(Context context, float value) {
        return Math.round(value * context.getResources().getDisplayMetrics().density);
    }

    static GradientDrawable shape(int fill, int radiusPx, int strokePx, int strokeColor) {
        GradientDrawable drawable = new GradientDrawable();
        drawable.setShape(GradientDrawable.RECTANGLE);
        drawable.setColor(fill);
        drawable.setCornerRadius(radiusPx);
        if (strokePx > 0) drawable.setStroke(strokePx, strokeColor);
        return drawable;
    }

    static GradientDrawable gradient(int from, int to, int radiusPx) {
        GradientDrawable drawable =
                new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, new int[] {from, to});
        drawable.setCornerRadius(radiusPx);
        return drawable;
    }

    static Button button(Context context, String label, boolean primary) {
        Button button = new Button(context);
        button.setText(label);
        button.setAllCaps(false);
        button.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        button.setTypeface(Typeface.DEFAULT, primary ? Typeface.BOLD : Typeface.NORMAL);
        button.setStateListAnimator(null);
        button.setGravity(Gravity.CENTER);

        int radius = dp(context, 13);
        GradientDrawable background;
        if (primary) {
            background =
                    gradient(
                            context.getColor(R.color.gold_soft),
                            context.getColor(R.color.gold),
                            radius);
            button.setTextColor(context.getColor(R.color.ink));
        } else {
            background =
                    shape(
                            Color.TRANSPARENT,
                            radius,
                            Math.max(1, dp(context, 1)),
                            context.getColor(R.color.line));
            button.setTextColor(context.getColor(R.color.text));
        }

        button.setBackground(
                new RippleDrawable(ColorStateList.valueOf(RIPPLE), background, null));
        button.setPadding(dp(context, 20), dp(context, 12), dp(context, 20), dp(context, 12));
        button.setMinHeight(dp(context, 48));
        button.setMinimumHeight(dp(context, 48));
        return button;
    }

    static TextView text(Context context, CharSequence value, float sp, int color) {
        TextView view = new TextView(context);
        view.setText(value);
        view.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        view.setTextColor(color);
        return view;
    }
}
