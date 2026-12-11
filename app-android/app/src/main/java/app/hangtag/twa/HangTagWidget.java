package app.hangtag.twa;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.view.View;
import android.widget.RemoteViews;

import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Locale;

/**
 * Home-screen widget: today's planned outfit (or tomorrow's), as the app last saw it.
 * The app writes what to show (HangTagPlugin.setWidget): up to two days, each with a date,
 * a title, a line under it and a picture of the outfit. The widget picks the entry for today,
 * so it moves on to tomorrow's outfit by itself after midnight.
 */
public class HangTagWidget extends AppWidgetProvider {

    static final String PREFS = "hangtag_widget";
    private static final String SITE = "https://personalcloset.vercel.app";

    @Override
    public void onUpdate(Context ctx, AppWidgetManager manager, int[] ids) {
        RemoteViews v = views(ctx);
        for (int id : ids) manager.updateAppWidget(id, v);
    }

    /** Redraw every HangTag widget on the home screen (after the app saved something new). */
    static void refresh(Context ctx) {
        AppWidgetManager m = AppWidgetManager.getInstance(ctx);
        int[] ids = m.getAppWidgetIds(new ComponentName(ctx, HangTagWidget.class));
        if (ids == null || ids.length == 0) return;
        RemoteViews v = views(ctx);
        for (int id : ids) m.updateAppWidget(id, v);
    }

    private static String day(int plus) {
        Calendar c = Calendar.getInstance();
        c.add(Calendar.DATE, plus);
        return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(c.getTime());
    }

    static RemoteViews views(Context ctx) {
        SharedPreferences p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String today = day(0), tomorrow = day(1);
        int pick = -1;
        String label = "";
        for (int i = 0; i < 2; i++) {
            if (today.equals(p.getString("date" + i, ""))) { pick = i; label = "Today"; break; }
        }
        if (pick < 0) {
            for (int i = 0; i < 2; i++) {
                if (tomorrow.equals(p.getString("date" + i, ""))) { pick = i; label = "Tomorrow"; break; }
            }
        }

        RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget_today);
        String path;
        if (pick >= 0) {
            v.setTextViewText(R.id.widget_label, label);
            v.setTextViewText(R.id.widget_title, p.getString("title" + pick, "Your outfit"));
            String sub = p.getString("subtitle" + pick, "");
            v.setTextViewText(R.id.widget_subtitle, sub);
            v.setViewVisibility(R.id.widget_subtitle, sub.isEmpty() ? View.GONE : View.VISIBLE);
            Bitmap bmp = picture(p.getString("image" + pick, ""));
            if (bmp != null) {
                v.setImageViewBitmap(R.id.widget_image, bmp);
                v.setViewVisibility(R.id.widget_image, View.VISIBLE);
                v.setViewVisibility(R.id.widget_empty, View.GONE);
            } else {
                v.setViewVisibility(R.id.widget_image, View.GONE);
                v.setViewVisibility(R.id.widget_empty, View.VISIBLE);
            }
            path = "/outfits";
        } else {
            boolean signedIn = p.getBoolean("set", false);
            v.setTextViewText(R.id.widget_label, "HangTag");
            v.setTextViewText(R.id.widget_title, signedIn ? "Nothing planned" : "Open HangTag");
            v.setTextViewText(R.id.widget_subtitle, signedIn ? "Tap for outfit ideas for today" : "Your planned outfits show here");
            v.setViewVisibility(R.id.widget_subtitle, View.VISIBLE);
            v.setViewVisibility(R.id.widget_image, View.GONE);
            v.setViewVisibility(R.id.widget_empty, View.VISIBLE);
            path = signedIn ? "/today" : "/closet";
        }

        Intent open = new Intent(Intent.ACTION_VIEW, Uri.parse(SITE + path), ctx, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(ctx, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        v.setOnClickPendingIntent(R.id.widget_root, pi);
        return v;
    }

    /** The outfit picture, small enough for a widget (they have a memory limit). */
    private static Bitmap picture(String file) {
        if (file == null || file.isEmpty()) return null;
        try {
            BitmapFactory.Options o = new BitmapFactory.Options();
            o.inJustDecodeBounds = true;
            BitmapFactory.decodeFile(file, o);
            int sample = 1;
            while (o.outWidth / (sample * 2) >= 480 && o.outHeight / (sample * 2) >= 480) sample *= 2;
            BitmapFactory.Options load = new BitmapFactory.Options();
            load.inSampleSize = sample;
            return BitmapFactory.decodeFile(file, load);
        } catch (Exception e) {
            return null;
        }
    }
}
