package app.hangtag.twa;

import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.provider.MediaStore;

import java.util.ArrayList;

/**
 * "Choose photos" inside the app: opens the phone's own gallery app (like WhatsApp's
 * attach → Gallery) instead of the browser's photo picker. The web page opens
 * hangtag://pick?to=/add&mode=worn&multiple=1; the chosen photos are sent the same way
 * as a share and HangTag reopens on that page with them.
 */
public class PickActivity extends ShareActivity {
    private static final int PICK = 1;

    @Override
    protected void handle(Intent in) {
        Uri link = in.getData();
        String to = link == null ? null : link.getQueryParameter("to");
        String mode = link == null ? null : link.getQueryParameter("mode");
        boolean multiple = link != null && "1".equals(link.getQueryParameter("multiple"));
        if (to == null || !to.matches("/[a-z]{2,12}")) to = "/add";
        extraQuery = "&to=" + encode(to) + (mode != null && mode.matches("[a-z]{2,12}") ? "&mode=" + mode : "");

        // The gallery app(s): Android asks which one the first time, with "Always".
        Intent pick = new Intent(Intent.ACTION_PICK);
        pick.setDataAndType(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, "image/*");
        if (multiple) pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        try {
            startActivityForResult(pick, PICK);
        } catch (ActivityNotFoundException e) {
            // no gallery app: fall back to the general file chooser
            Intent any = new Intent(Intent.ACTION_GET_CONTENT);
            any.setType("image/*");
            any.addCategory(Intent.CATEGORY_OPENABLE);
            if (multiple) any.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            try {
                startActivityForResult(any, PICK);
            } catch (ActivityNotFoundException e2) {
                finish();
            }
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != PICK) return;
        ArrayList<Uri> uris = new ArrayList<>();
        if (resultCode == RESULT_OK && data != null) {
            ClipData clip = data.getClipData();
            if (clip != null) {
                for (int i = 0; i < clip.getItemCount(); i++) {
                    Uri u = clip.getItemAt(i).getUri();
                    if (u != null) uris.add(u);
                }
            }
            if (uris.isEmpty() && data.getData() != null) uris.add(data.getData());
        }
        if (uris.isEmpty()) {
            finish(); // cancelled: back to HangTag, where you were
            return;
        }
        sendAndOpen(uris);
    }
}
