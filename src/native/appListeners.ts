/**
 * Android アプリのライフサイクル・戻るボタン（Capacitor の App プラグイン）。
 * NativeBridge から動的 import する（Web ビルドでは読み込まれない）
 */
import { App } from "@capacitor/app";
import { useUiStore } from "@/stores/useUiStore";
import { resumeHealth } from "./healthClient";

/**
 * 戻るボタンと、アプリが前面に戻ったときの処理を登録する。戻り値は登録解除。
 * - 戻るボタン: 開いているものを1つ閉じる（useUiStore.handleBack）。閉じるものが無ければアプリを背面へ。
 *   backButton に listener を付けると、WebView の既定の「戻る」（= アプリ終了）は無効になる
 * - 前面に戻った: 「今日」と「いま何時か」を追従させる（開いたまま0時を越えた・何時間も後に開いた）。
 *   ヘルスコネクトは読み直させ、許可を確かめ直す（設定で取り消されていることがある）
 */
export async function registerAppListeners(): Promise<() => void> {
  const back = await App.addListener("backButton", () => {
    if (!useUiStore.getState().handleBack()) void App.minimizeApp();
  });
  const resume = await App.addListener("resume", () => {
    useUiStore.getState().syncDay(new Date());
    void resumeHealth();
  });
  return () => {
    void back.remove();
    void resume.remove();
  };
}
