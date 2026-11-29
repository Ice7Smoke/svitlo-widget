package ua.svitlo.widget;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONObject;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** Віджет: зверху номер групи, знизу графік на сьогодні. */
public class OutageWidget extends AppWidgetProvider {

    static final String ACTION_REFRESH = "ua.svitlo.widget.REFRESH";

    @Override
    public void onUpdate(Context ctx, AppWidgetManager mgr, int[] ids) {
        refreshAsync(ctx, ids);
    }

    @Override
    public void onReceive(Context ctx, Intent intent) {
        super.onReceive(ctx, intent);
        if (ACTION_REFRESH.equals(intent.getAction())) {
            refreshAsync(ctx, allIds(ctx));
        }
    }

    @Override
    public void onDeleted(Context ctx, int[] ids) {
        for (int id : ids) Data.remove(ctx, id);
    }

    private void refreshAsync(Context ctx, int[] ids) {
        final Context app = ctx.getApplicationContext();
        final PendingResult pr = goAsync();
        new Thread(() -> {
            try {
                updateAll(app, ids);
            } finally {
                pr.finish();
            }
        }).start();
    }

    static int[] allIds(Context ctx) {
        return AppWidgetManager.getInstance(ctx).getAppWidgetIds(new ComponentName(ctx, OutageWidget.class));
    }

    /** Оновлює віджети. Викликати НЕ з головного потоку (є мережа). */
    static void updateAll(Context ctx, int[] ids) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
        Map<String, Data.Region> loaded = new HashMap<>();
        int nextChange = Integer.MAX_VALUE;

        for (int id : ids) {
            RemoteViews rv = new RemoteViews(ctx.getPackageName(), R.layout.widget);
            String region = Data.region(ctx, id);
            String group = Data.group(ctx, id);

            if (region == null || group == null) {
                rv.setTextViewText(R.id.group, "—");
                rv.setTextViewText(R.id.status, "Налаштуйте");
                rv.setTextViewText(R.id.slots, "Натисніть, щоб обрати регіон і групу");
                rv.setOnClickPendingIntent(R.id.root, configIntent(ctx, id));
                mgr.updateAppWidget(id, rv);
                continue;
            }

            if (!loaded.containsKey(region)) loaded.put(region, Data.loadRegion(ctx, region));
            Data.Region data = loaded.get(region);

            int nowMin = Data.nowMin();
            rv.setTextViewText(R.id.group, group);
            rv.setOnClickPendingIntent(R.id.root, refreshIntent(ctx));

            if (data == null) {
                setStatus(rv, "Немає з'єднання", false);
                rv.setTextViewText(R.id.slots, "Натисніть, щоб оновити");
                rv.setImageViewBitmap(R.id.bar, BarRenderer.render("unknown", java.util.Collections.emptyList(), nowMin));
                mgr.updateAppWidget(id, rv);
                continue;
            }
            if (!data.hasGroup(group)) {
                setStatus(rv, "Групи немає", false);
                rv.setTextViewText(R.id.slots, "Перевірте налаштування віджета");
                rv.setOnClickPendingIntent(R.id.root, configIntent(ctx, id));
                mgr.updateAppWidget(id, rv);
                continue;
            }

            JSONObject day = data.day(group, Data.today());
            String status = day == null ? "unknown" : day.optString("status", "unknown");
            List<Data.Interval> list = Data.intervals(day);
            if ("scheduled".equals(status) && list.isEmpty()) status = "no-outages";

            // стан зараз
            String text;
            boolean off = false;
            Data.Interval cur = null, next = null;
            for (Data.Interval i : list) {
                if (i.from <= nowMin && nowMin < i.to) cur = i;
                if (i.from > nowMin && next == null) next = i;
                if (i.from > nowMin) nextChange = Math.min(nextChange, i.from);
                if (i.to > nowMin) nextChange = Math.min(nextChange, i.to);
            }
            switch (status) {
                case "unknown": text = "Графіка ще немає"; break;
                case "emergency": text = "Аварійні відключення"; off = true; break;
                default:
                    if (cur != null) {
                        text = (cur.maybe ? "Можливо немає до " : "Немає до ") + cur.toText;
                        off = !cur.maybe;
                    } else if (next != null) {
                        text = "Є до " + next.fromText;
                    } else {
                        text = "Світло є";
                    }
            }
            setStatus(rv, text, off);

            String slots;
            if ("unknown".equals(status)) slots = "Графік на сьогодні ще не опубліковано";
            else if ("no-outages".equals(status)) slots = "Сьогодні відключень не заплановано";
            else if ("emergency".equals(status)) slots = "Аварійні відключення";
            else {
                StringBuilder sb = new StringBuilder("Без світла: ");
                for (int k = 0; k < list.size(); k++) {
                    Data.Interval i = list.get(k);
                    if (k > 0) sb.append(", ");
                    sb.append(i.fromText).append('–').append(i.toText);
                    if (i.maybe) sb.append('?');
                }
                slots = sb.toString();
            }
            if (data.offline) slots = "⚠ " + slots;
            rv.setTextViewText(R.id.slots, slots);
            rv.setImageViewBitmap(R.id.bar, BarRenderer.render(status, list, nowMin));
            showTomorrow(rv, data, group);
            mgr.updateAppWidget(id, rv);
        }

        scheduleNext(ctx, nextChange);
    }

    /** Рядок «Завтра» — лише коли графік на завтра вже опубліковано. */
    private static void showTomorrow(RemoteViews rv, Data.Region data, String group) {
        JSONObject tom = data.day(group, Data.tomorrow());
        String st = tom == null ? "unknown" : tom.optString("status", "unknown");
        if ("unknown".equals(st)) {
            rv.setViewVisibility(R.id.tomRow, View.GONE);
            return;
        }
        List<Data.Interval> list = Data.intervals(tom);
        String text;
        if ("emergency".equals(st)) text = "аварійні";
        else if (list.isEmpty()) text = "без відключень";
        else {
            StringBuilder sb = new StringBuilder();
            for (int k = 0; k < list.size(); k++) {
                Data.Interval i = list.get(k);
                if (k > 0) sb.append(", ");
                sb.append(i.fromText).append('–').append(i.toText);
                if (i.maybe) sb.append('?');
            }
            text = sb.toString();
        }
        rv.setViewVisibility(R.id.tomRow, View.VISIBLE);
        rv.setImageViewBitmap(R.id.tomBar, BarRenderer.renderMini(st, list));
        rv.setTextViewText(R.id.tomSlots, text);
        // трохи менший номер групи, щоб усе влізло у віджет 2 клітинки заввишки
        rv.setTextViewTextSize(R.id.group, TypedValue.COMPLEX_UNIT_SP, 28);
    }

    private static void setStatus(RemoteViews rv, String text, boolean off) {
        rv.setTextViewText(R.id.status, text);
        rv.setInt(R.id.status, "setBackgroundResource", off ? R.drawable.pill_off : R.drawable.pill_bg);
        if (off) rv.setTextColor(R.id.status, Color.WHITE);
    }

    /** Наступне оновлення: на найближчій зміні стану, але не пізніше ніж за 15 хв. */
    private static void scheduleNext(Context ctx, int nextChangeMin) {
        long delay = 15 * 60 * 1000L;
        if (nextChangeMin != Integer.MAX_VALUE) {
            long toChange = (nextChangeMin - Data.nowMin()) * 60 * 1000L + 30 * 1000L;
            if (toChange > 0) delay = Math.min(delay, toChange);
        }
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am != null) am.set(AlarmManager.RTC, System.currentTimeMillis() + delay, refreshIntent(ctx));
    }

    static PendingIntent refreshIntent(Context ctx) {
        Intent i = new Intent(ctx, OutageWidget.class).setAction(ACTION_REFRESH);
        return PendingIntent.getBroadcast(ctx, 0, i,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static PendingIntent configIntent(Context ctx, int id) {
        Intent i = new Intent(ctx, ConfigActivity.class)
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(ctx, id, i,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
