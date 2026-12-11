package jp.ynomura.mizulog;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Logger;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * きろくのバックアップをファイルに保存する（みずログ専用の小さなプラグイン。JS 側は src/native/backupFile.ts）。
 *
 * アプリの WebView はブラウザと違ってダウンロード（a 要素の download）を受け付けないため、
 * Android の「保存先を選ぶ画面」（ACTION_CREATE_DOCUMENT）を開き、選ばれた場所に書き込む。
 * 選ばれたファイル1つへの書き込み許可だけをもらうので、ストレージの権限は要らない（Android 7 以降で動く）。
 * - save({ fileName, text }) : 保存したら { saved: true }、画面でやめたら { saved: false }。書けなければ reject
 */
@CapacitorPlugin(name = "BackupFile")
public class BackupFilePlugin extends Plugin {

    @PluginMethod
    public void save(PluginCall call) {
        String fileName = call.getString("fileName");
        String text = call.getString("text");
        if (fileName == null || fileName.isEmpty() || text == null) {
            call.reject("fileName and text are required");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("application/json")
            .putExtra(Intent.EXTRA_TITLE, fileName);
        startActivityForResult(call, intent, "onSaveResult");
    }

    @ActivityCallback
    private void onSaveResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        Uri uri = data != null ? data.getData() : null;
        if (result.getResultCode() != Activity.RESULT_OK || uri == null) {
            JSObject ret = new JSObject();
            ret.put("saved", false);
            call.resolve(ret);
            return;
        }
        String text = call.getString("text", "");
        // 書き込みは小さいが、プラグインの処理は1本のスレッドで順番に動くので別スレッドで行う
        new Thread(() -> {
            try {
                write(uri, text);
                JSObject ret = new JSObject();
                ret.put("saved", true);
                call.resolve(ret);
            } catch (Exception e) {
                Logger.error(Logger.tags("BackupFile"), "Failed to write the backup file", e);
                call.reject("Failed to write the backup file", e);
            }
        }, "mizulog-backup-save").start();
    }

    /** "wt"（切り詰めて書く）に対応していない保存先もあるので、そのときは "w" で書く（新しく作ったファイルなので同じ結果） */
    private void write(Uri uri, String text) throws IOException {
        byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
        OutputStream out;
        try {
            out = getContext().getContentResolver().openOutputStream(uri, "wt");
        } catch (FileNotFoundException | IllegalArgumentException | UnsupportedOperationException e) {
            out = getContext().getContentResolver().openOutputStream(uri, "w");
        }
        if (out == null) throw new IOException("openOutputStream returned null");
        try (OutputStream o = out) {
            o.write(bytes);
            o.flush();
        }
    }
}
