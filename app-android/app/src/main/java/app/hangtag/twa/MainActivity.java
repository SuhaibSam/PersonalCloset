package app.hangtag.twa;

import android.content.res.Configuration;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

/** HangTag: the website (personalcloset.vercel.app) with native gallery, sharing and links. */
public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(HangTagPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // Capacitor sets the bars from a queued task during start-up; queue ours after it so the
        // saved Light/Dark choice wins from the first frame.
        getWindow().getDecorView().post(() -> HangTagPlugin.applyBars(this));
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig); // Capacitor resets the bars to the phone's theme here
        HangTagPlugin.applyBars(this);
        getWindow().getDecorView().post(() -> HangTagPlugin.applyBars(this));
    }
}
