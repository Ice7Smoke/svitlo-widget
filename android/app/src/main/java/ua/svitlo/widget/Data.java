package ua.svitlo.widget;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.FileInputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.List;

/** Завантаження даних із сайту, кеш і налаштування віджетів. */
final class Data {
    private Data() {}

    static final String DATA_URL = BuildConfig.DATA_URL;

    // ---------- мережа ----------

    static String download(String name) throws Exception {
        long bust = System.currentTimeMillis() / 60000;
        URL url = new URL(DATA_URL + name + "?t=" + bust);
        HttpURLConnection c = (HttpURLConnection) url.openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(15000);
        c.setUseCaches(false);
        try {
            int code = c.getResponseCode();
            if (code != 200) throw new Exception("HTTP " + code);
            try (InputStream in = c.getInputStream()) {
                return readAll(in);
            }
        } finally {
            c.disconnect();
        }
    }

    private static String readAll(InputStream in) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }

    /** Дані регіону: з мережі, а якщо немає з'єднання — з кешу. */
    static Region loadRegion(Context ctx, String regionId) {
        File cache = new File(ctx.getFilesDir(), "region-" + regionId + ".json");
        try {
            String text = download(regionId + ".json");
            JSONObject obj = new JSONObject(text);
            try (FileOutputStream fo = new FileOutputStream(cache)) {
                fo.write(text.getBytes(StandardCharsets.UTF_8));
            }
            return new Region(obj, false);
        } catch (Exception e) {
            try (FileInputStream fi = new FileInputStream(cache)) {
                return new Region(new JSONObject(readAll(fi)), true);
            } catch (Exception ignored) {
                return null;
            }
        }
    }

    static final class Region {
        final JSONObject json;
        final boolean offline;
        Region(JSONObject json, boolean offline) { this.json = json; this.offline = offline; }

        /** День (сьогодні) для групи або null. */
        JSONObject day(String group, String date) {
            JSONObject groups = json.optJSONObject("groups");
            if (groups == null) return null;
            JSONArray days = groups.optJSONArray(group);
            if (days == null) return null;
            for (int i = 0; i < days.length(); i++) {
                JSONObject d = days.optJSONObject(i);
                if (d != null && date.equals(d.optString("date"))) return d;
            }
            return new JSONObject(); // група є, але дня немає → «невідомо»
        }

        boolean hasGroup(String group) {
            JSONObject groups = json.optJSONObject("groups");
            return groups != null && groups.has(group);
        }
    }

    // ---------- інтервали ----------

    static final class Interval {
        final int from, to;
        final String fromText, toText;
        final boolean maybe;
        Interval(String f, String t, boolean maybe) {
            this.fromText = f; this.toText = t; this.maybe = maybe;
            this.from = toMin(f); this.to = toMin(t);
        }
    }

    static List<Interval> intervals(JSONObject day) {
        List<Interval> list = new ArrayList<>();
        if (day == null) return list;
        JSONArray arr = day.optJSONArray("intervals");
        if (arr == null) return list;
        for (int i = 0; i < arr.length(); i++) {
            JSONObject o = arr.optJSONObject(i);
            if (o == null) continue;
            list.add(new Interval(o.optString("from", "00:00"), o.optString("to", "00:00"),
                    "maybe".equals(o.optString("kind"))));
        }
        return list;
    }

    static int toMin(String t) {
        if ("24:00".equals(t)) return 1440;
        try {
            return Integer.parseInt(t.substring(0, 2)) * 60 + Integer.parseInt(t.substring(3, 5));
        } catch (Exception e) {
            return 0;
        }
    }

    // ---------- час у Києві ----------

    static ZoneId kyiv() {
        try { return ZoneId.of("Europe/Kyiv"); } catch (Exception e) { return ZoneId.of("Europe/Kiev"); }
    }

    static ZonedDateTime now() { return ZonedDateTime.now(kyiv()); }

    static String today() {
        ZonedDateTime n = now();
        return String.format(java.util.Locale.ROOT, "%04d-%02d-%02d", n.getYear(), n.getMonthValue(), n.getDayOfMonth());
    }

    static String tomorrow() {
        ZonedDateTime n = now().plusDays(1);
        return String.format(java.util.Locale.ROOT, "%04d-%02d-%02d", n.getYear(), n.getMonthValue(), n.getDayOfMonth());
    }

    static int nowMin() {
        ZonedDateTime n = now();
        return n.getHour() * 60 + n.getMinute();
    }

    // ---------- налаштування ----------

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences("svitlo", Context.MODE_PRIVATE);
    }

    static void save(Context ctx, int widgetId, String region, String regionName, String group) {
        prefs(ctx).edit()
                .putString("region_" + widgetId, region)
                .putString("regionName_" + widgetId, regionName)
                .putString("group_" + widgetId, group)
                .putString("region_default", region)
                .putString("regionName_default", regionName)
                .putString("group_default", group)
                .apply();
    }

    static String region(Context ctx, int id) { return prefs(ctx).getString("region_" + id, null); }
    static String regionName(Context ctx, int id) { return prefs(ctx).getString("regionName_" + id, ""); }
    static String group(Context ctx, int id) { return prefs(ctx).getString("group_" + id, null); }
    static String defaultRegion(Context ctx) { return prefs(ctx).getString("region_default", null); }
    static String defaultGroup(Context ctx) { return prefs(ctx).getString("group_default", null); }

    static void remove(Context ctx, int id) {
        prefs(ctx).edit()
                .remove("region_" + id)
                .remove("regionName_" + id)
                .remove("group_" + id)
                .apply();
    }
}
