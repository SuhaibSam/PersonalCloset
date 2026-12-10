package app.hangtag.twa;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Matrix;
import android.media.ExifInterface;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import com.google.androidbrowserhelper.trusted.LauncherActivity;

import java.io.ByteArrayOutputStream;
import java.io.DataOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.security.SecureRandom;
import java.util.ArrayList;

/**
 * "Share → HangTag" from any app (Gallery, screenshots, shopping apps).
 *
 * Shrinks the shared photos, sends them to the HangTag website under a random one-time
 * code (/api/share-inbox), then opens HangTag on /share?inbox=<code>, where the signed-in
 * page collects them. This doesn't depend on the browser's own share handling.
 */
public class ShareActivity extends Activity {
    /** Extra query for the /share page, e.g. "&to=/add&mode=worn" (set by PickActivity). */
    protected String extraQuery = "";
    private static final int MAX_PHOTOS = 10;
    private static final int MAX_SIDE = 2048;
    private static final int MAX_BYTES = 3_500_000;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (savedInstanceState == null) handle(getIntent());
    }

    /** A share from another app: photos, or a link / some text. */
    protected void handle(Intent in) {
        final ArrayList<Uri> uris = new ArrayList<>();
        String action = in.getAction();
        if (Intent.ACTION_SEND.equals(action)) {
            Uri u = in.getParcelableExtra(Intent.EXTRA_STREAM);
            if (u != null) uris.add(u);
        } else if (Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            ArrayList<Uri> list = in.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (list != null) uris.addAll(list);
        }
        ClipData clip = in.getClipData();
        if (uris.isEmpty() && clip != null) {
            for (int i = 0; i < clip.getItemCount(); i++) {
                Uri u = clip.getItemAt(i).getUri();
                if (u != null) uris.add(u);
            }
        }

        if (uris.isEmpty()) {
            // a link or some text (e.g. from a shopping app)
            String text = in.getStringExtra(Intent.EXTRA_TEXT);
            open(text == null ? "/share" : "/share?text=" + encode(text));
            return;
        }

        sendAndOpen(uris);
    }

    /** Shrinks and sends the photos, then opens HangTag's /share page with them. */
    protected void sendAndOpen(final ArrayList<Uri> uris) {
        showProgress(Math.min(uris.size(), MAX_PHOTOS));
        new Thread(() -> {
            final String code = newCode();
            int sent = 0;
            for (int i = 0; i < uris.size() && i < MAX_PHOTOS; i++) {
                try {
                    byte[] jpg = shrink(uris.get(i));
                    if (jpg != null && upload(code, sent, jpg)) sent++;
                } catch (Exception ignored) {
                    // skip this one; the others still go through
                }
            }
            final int ok = sent;
            runOnUiThread(() -> {
                if (ok == 0) {
                    Toast.makeText(this, "Couldn't send that to HangTag. Check your internet and try again.", Toast.LENGTH_LONG).show();
                    open("/share?failed=1");
                } else {
                    open("/share?inbox=" + code + extraQuery);
                }
            });
        }).start();
    }

    /** Opens HangTag (the full-screen web app) on a page of the site. */
    protected void open(String path) {
        Uri url = Uri.parse("https://" + getString(R.string.hostName) + path);
        Intent i = new Intent(Intent.ACTION_VIEW, url, this, LauncherActivity.class);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        startActivity(i);
        finish();
    }

    protected void showProgress(int count) {
        setFinishOnTouchOutside(false);
        int pad = (int) (24 * getResources().getDisplayMetrics().density);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.HORIZONTAL);
        box.setGravity(Gravity.CENTER_VERTICAL);
        box.setPadding(pad, pad, pad, pad);
        box.setBackgroundColor(Color.WHITE);
        ProgressBar spinner = new ProgressBar(this);
        TextView label = new TextView(this);
        label.setText(count == 1 ? "Sending your photo to HangTag…" : "Sending " + count + " photos to HangTag…");
        label.setTextSize(16);
        label.setTextColor(Color.rgb(27, 33, 48));
        label.setPadding(pad / 2, 0, 0, 0);
        box.addView(spinner);
        box.addView(label);
        setContentView(box);
    }

    /** Reads a shared photo, turns it the right way up and makes it small enough to send. */
    private byte[] shrink(Uri uri) throws Exception {
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        try (InputStream s = getContentResolver().openInputStream(uri)) {
            BitmapFactory.decodeStream(s, null, bounds);
        }
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null;

        int sample = 1;
        while (Math.max(bounds.outWidth, bounds.outHeight) / (sample * 2) >= MAX_SIDE) sample *= 2;
        BitmapFactory.Options opts = new BitmapFactory.Options();
        opts.inSampleSize = sample;
        Bitmap bmp;
        try (InputStream s = getContentResolver().openInputStream(uri)) {
            bmp = BitmapFactory.decodeStream(s, null, opts);
        }
        if (bmp == null) return null;

        int rotation = 0;
        try (InputStream s = getContentResolver().openInputStream(uri)) {
            if (s != null) {
                int o = new ExifInterface(s).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
                if (o == ExifInterface.ORIENTATION_ROTATE_90) rotation = 90;
                else if (o == ExifInterface.ORIENTATION_ROTATE_180) rotation = 180;
                else if (o == ExifInterface.ORIENTATION_ROTATE_270) rotation = 270;
            }
        } catch (Exception ignored) {
            // no orientation info: keep as is
        }

        float scale = Math.min(1f, (float) MAX_SIDE / Math.max(bmp.getWidth(), bmp.getHeight()));
        if (rotation != 0 || scale < 1f) {
            Matrix m = new Matrix();
            m.postScale(scale, scale);
            m.postRotate(rotation);
            Bitmap turned = Bitmap.createBitmap(bmp, 0, 0, bmp.getWidth(), bmp.getHeight(), m, true);
            if (turned != bmp) bmp.recycle();
            bmp = turned;
        }

        ByteArrayOutputStream out = new ByteArrayOutputStream();
        int quality = 90;
        bmp.compress(Bitmap.CompressFormat.JPEG, quality, out);
        while (out.size() > MAX_BYTES && quality > 45) {
            out.reset();
            quality -= 15;
            bmp.compress(Bitmap.CompressFormat.JPEG, quality, out);
        }
        bmp.recycle();
        return out.toByteArray();
    }

    /** Sends one photo to the HangTag website. */
    private boolean upload(String code, int index, byte[] jpg) throws Exception {
        String boundary = "----HangTag" + System.nanoTime();
        URL url = new URL("https://" + getString(R.string.hostName) + "/api/share-inbox");
        HttpURLConnection c = (HttpURLConnection) url.openConnection();
        try {
            c.setConnectTimeout(15000);
            c.setReadTimeout(30000);
            c.setDoOutput(true);
            c.setRequestMethod("POST");
            c.setRequestProperty("Content-Type", "multipart/form-data; boundary=" + boundary);
            try (DataOutputStream o = new DataOutputStream(c.getOutputStream())) {
                field(o, boundary, "code", code);
                field(o, boundary, "index", String.valueOf(index));
                o.writeBytes("--" + boundary + "\r\n");
                o.writeBytes("Content-Disposition: form-data; name=\"photo\"; filename=\"photo.jpg\"\r\n");
                o.writeBytes("Content-Type: image/jpeg\r\n\r\n");
                o.write(jpg);
                o.writeBytes("\r\n--" + boundary + "--\r\n");
            }
            int status = c.getResponseCode();
            return status >= 200 && status < 300;
        } finally {
            c.disconnect();
        }
    }

    private static void field(DataOutputStream o, String boundary, String name, String value) throws Exception {
        o.writeBytes("--" + boundary + "\r\n");
        o.writeBytes("Content-Disposition: form-data; name=\"" + name + "\"\r\n\r\n");
        o.writeBytes(value + "\r\n");
    }

    private static String newCode() {
        byte[] b = new byte[16];
        new SecureRandom().nextBytes(b);
        StringBuilder sb = new StringBuilder();
        for (byte x : b) sb.append(String.format("%02x", x));
        return sb.toString();
    }

    protected static String encode(String s) {
        try {
            return URLEncoder.encode(s, "UTF-8");
        } catch (Exception e) {
            return "";
        }
    }
}
