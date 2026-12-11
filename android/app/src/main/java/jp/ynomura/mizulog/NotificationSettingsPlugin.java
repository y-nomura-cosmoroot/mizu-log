package jp.ynomura.mizulog;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * 端末の通知設定まわり（みずログ専用の小さなプラグイン。JS 側は src/native/notifications.ts）。
 *
 * 通知チャンネルの音・バイブ・ロック画面の表示は、作ったあとは利用者しか変えられないため、
 * アプリからはその設定画面を開くことと、いまの音の名前を読むことだけをする。
 * - open({ channelId })       : そのチャンネルの設定画面（「通知の音を変える」）
 * - open({})                  : アプリの通知設定画面（拒否した通知の許可を戻す）
 * - getSound({ channelId })   : そのチャンネルでいま鳴る音（状態パネルに名前を出す）
 * 設定画面を開けない端末では、アプリ情報の画面を開く
 */
@CapacitorPlugin(name = "NotificationSettings")
public class NotificationSettingsPlugin extends Plugin {

    @PluginMethod
    public void open(PluginCall call) {
        String pkg = getContext().getPackageName();
        String channelId = call.getString("channelId");
        Intent intent;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (channelId != null && !channelId.isEmpty()) {
                intent = new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                    .putExtra(Settings.EXTRA_APP_PACKAGE, pkg)
                    .putExtra(Settings.EXTRA_CHANNEL_ID, channelId);
            } else {
                intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, pkg);
            }
        } else {
            intent = appDetails(pkg);
        }
        try {
            getActivity().startActivity(intent);
        } catch (ActivityNotFoundException e) {
            try {
                getActivity().startActivity(appDetails(pkg));
            } catch (ActivityNotFoundException e2) {
                call.reject("設定画面を開けませんでした", e2);
                return;
            }
        }
        call.resolve();
    }

    /**
     * チャンネルでいま鳴る音。戻り値:
     * - exists   : チャンネルがあるか（false なら他の項目は意味を持たない）
     * - silent   : 音が鳴らない（音を「なし」にした・サイレント／オフにした）
     * - isDefault: 端末の標準の通知音を使っている
     * - title    : 実際に鳴る音の名前（読めなければ null）
     */
    @PluginMethod
    public void getSound(PluginCall call) {
        Context ctx = getContext();
        String channelId = call.getString("channelId");
        JSObject ret = new JSObject();
        Uri uri;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = ctx.getSystemService(NotificationManager.class);
            NotificationChannel ch = (nm == null || channelId == null) ? null : nm.getNotificationChannel(channelId);
            if (ch == null) {
                ret.put("exists", false);
                call.resolve(ret);
                return;
            }
            uri = ch.getSound();
            // 重要度が「デフォルト」より下（サイレント・オフ）だと、音の設定があっても鳴らない
            if (uri == null || ch.getImportance() < NotificationManager.IMPORTANCE_DEFAULT) {
                ret.put("exists", true);
                ret.put("silent", true);
                call.resolve(ret);
                return;
            }
        } else {
            uri = Settings.System.DEFAULT_NOTIFICATION_URI;
        }
        boolean isDefault = RingtoneManager.isDefault(uri);
        // 標準の音は「デフォルト（◯◯）」ではなく、実際に鳴る音の名前を読む
        Uri actual = isDefault ? RingtoneManager.getActualDefaultRingtoneUri(ctx, RingtoneManager.TYPE_NOTIFICATION) : uri;
        ret.put("exists", true);
        ret.put("silent", actual == null);
        ret.put("isDefault", isDefault);
        // 名前は端末の音声ファイルを調べるので数秒かかることがある。プラグインの呼び出しは全部1本のスレッドで
        // 順に処理されるため、ここで待つと通知の予約まで遅れる。別スレッドで調べて返す
        new Thread(() -> {
            ret.put("title", titleOf(ctx, actual));
            call.resolve(ret);
        }, "mizulog-sound-title").start();
    }

    private static String titleOf(Context ctx, Uri uri) {
        if (uri == null) return null;
        try {
            Ringtone r = RingtoneManager.getRingtone(ctx, uri);
            return r == null ? null : r.getTitle(ctx);
        } catch (Exception e) {
            // 外部の音声ファイルなどで読めないことがある。名前が出ないだけにする
            return null;
        }
    }

    private static Intent appDetails(String pkg) {
        return new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", pkg, null));
    }
}
