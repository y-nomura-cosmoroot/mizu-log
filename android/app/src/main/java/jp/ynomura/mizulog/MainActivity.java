package jp.ynomura.mizulog;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // アプリ内のプラグインは super.onCreate より前に登録する（npm のプラグインは cap sync が自動で登録する）
        registerPlugin(NotificationSettingsPlugin.class);
        registerPlugin(BackupFilePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
