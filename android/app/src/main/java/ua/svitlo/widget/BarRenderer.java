package ua.svitlo.widget;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;

import java.util.List;

/** Малює смугу графіка на 24 години з підписами годин. */
final class BarRenderer {
    private BarRenderer() {}

    static final int ON = Color.parseColor("#FFC531");
    static final int OFF = Color.parseColor("#2C2F38");
    static final int MAYBE = Color.parseColor("#9C8A5C");
    static final int NOW = Color.parseColor("#E5482B");
    static final int TICK = Color.parseColor("#8E8E93");
    static final int UNKNOWN = Color.parseColor("#598E8E93");

    /**
     * @param status "scheduled" | "no-outages" | "emergency" | "unknown"
     */
    static Bitmap render(String status, List<Data.Interval> intervals, int nowMin) {
        final int W = 900, barH = 84, H = 124;
        final float r = 22f;
        Bitmap bmp = Bitmap.createBitmap(W, H, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(bmp);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);

        RectF bar = new RectF(0, 6, W, 6 + barH);
        Path clip = new Path();
        clip.addRoundRect(bar, r, r, Path.Direction.CW);

        c.save();
        c.clipPath(clip);

        if ("unknown".equals(status)) {
            p.setColor(UNKNOWN);
            c.drawRect(bar, p);
        } else if ("emergency".equals(status)) {
            p.setColor(OFF);
            c.drawRect(bar, p);
        } else {
            p.setColor(ON);
            c.drawRect(bar, p);
            for (Data.Interval i : intervals) {
                float x0 = W * i.from / 1440f, x1 = W * i.to / 1440f;
                if (i.maybe) {
                    p.setColor(MAYBE);
                    c.drawRect(x0, bar.top, x1, bar.bottom, p);
                    // діагональні смужки
                    c.save();
                    c.clipRect(x0, bar.top, x1, bar.bottom);
                    Paint s = new Paint(Paint.ANTI_ALIAS_FLAG);
                    s.setColor(OFF);
                    s.setStrokeWidth(9f);
                    for (float x = x0 - barH; x < x1 + barH; x += 24f) {
                        c.drawLine(x, bar.bottom, x + barH, bar.top, s);
                    }
                    c.restore();
                } else {
                    p.setColor(OFF);
                    c.drawRect(x0, bar.top, x1, bar.bottom, p);
                }
            }
            // розділювачі кожні 6 годин
            p.setColor(Color.argb(46, 0, 0, 0));
            for (int h = 6; h < 24; h += 6) {
                float x = W * h / 24f;
                c.drawRect(x - 1.5f, bar.top, x + 1.5f, bar.bottom, p);
            }
        }
        c.restore();

        // поточний час
        float nx = Math.max(4f, Math.min(W - 4f, W * nowMin / 1440f));
        p.setColor(NOW);
        c.drawRoundRect(new RectF(nx - 4f, 0, nx + 4f, barH + 12), 4f, 4f, p);

        // підписи годин
        Paint t = new Paint(Paint.ANTI_ALIAS_FLAG);
        t.setColor(TICK);
        t.setTextSize(26f);
        float y = H - 4;
        int[] hours = {0, 6, 12, 18, 24};
        for (int h : hours) {
            String s = String.format(java.util.Locale.ROOT, "%02d", h);
            float x = W * h / 24f;
            if (h == 0) t.setTextAlign(Paint.Align.LEFT);
            else if (h == 24) t.setTextAlign(Paint.Align.RIGHT);
            else t.setTextAlign(Paint.Align.CENTER);
            c.drawText(s, x, y, t);
        }
        return bmp;
    }

    /** Тонка смуга на завтра: без підписів годин і без риски «зараз». */
    static Bitmap renderMini(String status, List<Data.Interval> intervals) {
        final int W = 600, H = 30;
        final float r = 12f;
        Bitmap bmp = Bitmap.createBitmap(W, H, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(bmp);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        RectF bar = new RectF(0, 0, W, H);
        Path clip = new Path();
        clip.addRoundRect(bar, r, r, Path.Direction.CW);
        c.clipPath(clip);
        if ("emergency".equals(status)) {
            p.setColor(OFF);
            c.drawRect(bar, p);
            return bmp;
        }
        p.setColor(ON);
        c.drawRect(bar, p);
        for (Data.Interval i : intervals) {
            p.setColor(i.maybe ? MAYBE : OFF);
            c.drawRect(W * i.from / 1440f, 0, W * i.to / 1440f, H, p);
        }
        return bmp;
    }
}
