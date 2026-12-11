/**
 * 画面からファイルを保存する窓口（きろくのバックアップ）。Capacitor を静的に import しない。
 * - Web 版: ブラウザのダウンロード（スマホの Chrome なら端末の「ダウンロード」フォルダ）
 * - Android 版: アプリの WebView はダウンロード（<a download>）を受け付けないので、
 *   Android の「保存先を選ぶ画面」で保存する（BackupFilePlugin.java。ストレージの権限は要らない）
 */
import { IS_ANDROID_BUILD } from "./buildTarget";

/**
 * saved = 保存した / canceled = 保存先を選ぶ画面でやめた /
 * downloaded = ブラウザのダウンロードに渡した（保存できたかはブラウザしか知らない）/ failed = 保存できなかった
 */
export type SaveResult = "saved" | "canceled" | "downloaded" | "failed";

/** 文字列を JSON ファイルとして保存する */
export async function saveJsonFile(fileName: string, text: string): Promise<SaveResult> {
  if (IS_ANDROID_BUILD) {
    try {
      const { saveWithPicker } = await import("./backupFile");
      return (await saveWithPicker(fileName, text)) ? "saved" : "canceled";
    } catch {
      return "failed";
    }
  }
  try {
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    // すぐに無効にするとダウンロードが始まらないブラウザがあるので、少し待ってから片づける
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return "downloaded";
  } catch {
    return "failed";
  }
}
