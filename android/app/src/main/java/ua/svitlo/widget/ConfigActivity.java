package ua.svitlo.widget;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.AdapterView;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Spinner;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/** Вибір регіону та групи для віджета (і стартовий екран застосунку). */
public class ConfigActivity extends Activity {

    private int widgetId = AppWidgetManager.INVALID_APPWIDGET_ID;

    private final List<String> regionIds = new ArrayList<>();
    private final List<String> regionNames = new ArrayList<>();
    private final List<List<String>> regionGroups = new ArrayList<>();

    private int presetPos = -1;
    private String presetGroup = null;

    private Spinner regionSpinner, groupSpinner;
    private TextView status;
    private Button save;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        setResult(RESULT_CANCELED);

        Bundle extras = getIntent().getExtras();
        if (extras != null) {
            widgetId = extras.getInt(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        }
        // Результат «скасовано» має містити id, інакше лаунчер не прибере порожній віджет
        if (widgetId != AppWidgetManager.INVALID_APPWIDGET_ID) {
            setResult(RESULT_CANCELED, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId));
        }

        buildUi();
        loadRegions();
    }

    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }

    private TextView label(String text, int sizeSp, boolean bold) {
        TextView t = new TextView(this);
        t.setText(text);
        t.setTextSize(sizeSp);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        return t;
    }

    private void buildUi() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(dp(20), dp(20), dp(20), dp(24));

        box.addView(label("Графік відключень світла", 22, true));
        TextView sub = label(widgetId == AppWidgetManager.INVALID_APPWIDGET_ID
                ? "Оберіть регіон і групу. Потім затисніть головний екран → «Віджети» → «Світло»."
                : "Оберіть регіон і групу для віджета.", 15, false);
        sub.setPadding(0, dp(6), 0, dp(18));
        box.addView(sub);

        box.addView(label("Регіон", 14, true));
        regionSpinner = new Spinner(this);
        box.addView(regionSpinner, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(52)));

        TextView gl = label("Група", 14, true);
        gl.setPadding(0, dp(14), 0, 0);
        box.addView(gl);
        groupSpinner = new Spinner(this);
        box.addView(groupSpinner, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(52)));

        save = new Button(this);
        save.setText("Готово");
        save.setEnabled(false);
        save.setBackgroundColor(Color.parseColor("#FFC531"));
        save.setTextColor(Color.parseColor("#17181C"));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(52));
        lp.topMargin = dp(22);
        box.addView(save, lp);

        status = label("Завантаження регіонів…", 14, false);
        status.setGravity(Gravity.CENTER_HORIZONTAL);
        status.setPadding(0, dp(14), 0, 0);
        box.addView(status);

        ScrollView sv = new ScrollView(this);
        sv.addView(box);
        setContentView(sv);

        regionSpinner.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener() {
            @Override public void onItemSelected(AdapterView<?> parent, View view, int pos, long id) { showGroups(pos, pos == presetPos ? presetGroup : null); }
            @Override public void onNothingSelected(AdapterView<?> parent) {}
        });
        save.setOnClickListener(v -> onSave());
    }

    private void loadRegions() {
        new Thread(() -> {
            try {
                JSONObject idx = new JSONObject(Data.download("regions.json"));
                JSONArray arr = idx.getJSONArray("regions");
                List<String> ids = new ArrayList<>(), names = new ArrayList<>();
                List<List<String>> groups = new ArrayList<>();
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject r = arr.getJSONObject(i);
                    JSONArray g = r.optJSONArray("groups");
                    if (g == null || g.length() == 0) continue;
                    List<String> gl = new ArrayList<>();
                    for (int k = 0; k < g.length(); k++) gl.add(g.getString(k));
                    ids.add(r.getString("id"));
                    names.add(r.optString("name", r.getString("id")));
                    groups.add(gl);
                }
                runOnUiThread(() -> onRegions(ids, names, groups));
            } catch (Exception e) {
                runOnUiThread(() -> status.setText("Не вдалося завантажити список. Перевірте інтернет і відкрийте ще раз."));
            }
        }).start();
    }

    private void onRegions(List<String> ids, List<String> names, List<List<String>> groups) {
        regionIds.clear(); regionIds.addAll(ids);
        regionNames.clear(); regionNames.addAll(names);
        regionGroups.clear(); regionGroups.addAll(groups);

        ArrayAdapter<String> a = new ArrayAdapter<>(this, android.R.layout.simple_spinner_item, regionNames);
        a.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);
        regionSpinner.setAdapter(a);

        // попередній вибір: цей віджет → останній збережений
        String preRegion = widgetId != AppWidgetManager.INVALID_APPWIDGET_ID ? Data.region(this, widgetId) : null;
        String preGroup = widgetId != AppWidgetManager.INVALID_APPWIDGET_ID ? Data.group(this, widgetId) : null;
        if (preRegion == null) { preRegion = Data.defaultRegion(this); preGroup = Data.defaultGroup(this); }
        int pos = preRegion == null ? -1 : regionIds.indexOf(preRegion);
        presetPos = pos;
        presetGroup = preGroup;
        if (pos >= 0) {
            regionSpinner.setSelection(pos, false);
            showGroups(pos, preGroup);
        } else if (!regionIds.isEmpty()) {
            showGroups(0, null);
        }
        status.setText(regionIds.isEmpty() ? "Зараз немає даних по жодному регіону." : "");
        save.setEnabled(!regionIds.isEmpty());
    }

    private void showGroups(int regionPos, String select) {
        if (regionPos < 0 || regionPos >= regionGroups.size()) return;
        List<String> groups = regionGroups.get(regionPos);
        ArrayAdapter<String> a = new ArrayAdapter<>(this, android.R.layout.simple_spinner_item, groups);
        a.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);
        groupSpinner.setAdapter(a);
        if (select != null && groups.contains(select)) groupSpinner.setSelection(groups.indexOf(select));
    }

    private void onSave() {
        int rp = regionSpinner.getSelectedItemPosition();
        int gp = groupSpinner.getSelectedItemPosition();
        if (rp < 0 || gp < 0) return;
        String region = regionIds.get(rp);
        String name = regionNames.get(rp);
        String group = regionGroups.get(rp).get(gp);

        final int[] targets;
        if (widgetId != AppWidgetManager.INVALID_APPWIDGET_ID) {
            Data.save(this, widgetId, region, name, group);
            targets = new int[]{widgetId};
        } else {
            // відкрито як застосунок: застосовуємо до всіх віджетів
            targets = OutageWidget.allIds(this);
            for (int id : targets) Data.save(this, id, region, name, group);
            Data.save(this, AppWidgetManager.INVALID_APPWIDGET_ID, region, name, group);
        }

        save.setEnabled(false);
        status.setText("Зберігаю…");
        new Thread(() -> {
            OutageWidget.updateAll(getApplicationContext(), targets);
            runOnUiThread(() -> {
                if (widgetId != AppWidgetManager.INVALID_APPWIDGET_ID) {
                    setResult(RESULT_OK, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId));
                } else {
                    Toast.makeText(this, targets.length > 0
                            ? "Збережено. Віджети оновлено."
                            : "Збережено. Тепер додайте віджет «Світло» на головний екран.", Toast.LENGTH_LONG).show();
                }
                finish();
            });
        }).start();
    }
}
