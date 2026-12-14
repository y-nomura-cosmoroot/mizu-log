/**
 * ビルド先（Web / Android）ごとの出し分け。
 *
 * - `NEXT_PUBLIC_BUILD_TARGET` は next.config.ts がビルド時に埋め込む定数。
 *   これで分岐すると、使わない側のコードはビルド時に消える（Web に Capacitor、Android に OCR を載せない）
 * - 画面の出し分けには、実行時の `Capacitor.isNativePlatform()` ではなくこの定数を使う
 * - Capacitor はここで import しない（サーバーコンポーネントの layout.tsx からも読むため）
 */
export const IS_ANDROID_BUILD = process.env.NEXT_PUBLIC_BUILD_TARGET === "android";

/** カメラで薬名を読む機能（サーバーの OCR API を使う）は Web 版だけ */
export const SHOW_CAMERA_OCR = !IS_ANDROID_BUILD;

/** アプリのバージョン（android/app/build.gradle の versionName を next.config.ts が埋め込む）。せっていタブのいちばん下に出す */
export const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION || "";

/**
 * Web ビルドで Android 専用の画面を出すための localStorage キー（"1" で表示）。
 * dev サーバーでの目視確認と E2E 用。本番の Web ビルドでは効かない
 */
export const FORCE_ANDROID_UI_KEY = "mizu-log.forceAndroidUi";

const ALLOW_FORCE =
  process.env.NODE_ENV !== "production" || process.env.NEXT_PUBLIC_E2E === "1";

/**
 * Android 専用の画面（各タイミングの通知設定・せっていタブの通知パネル）を出すか。
 * localStorage を読むので、ハイドレーション後に描画されるコンポーネントからだけ呼ぶ
 */
export function showAndroidUi(): boolean {
  if (IS_ANDROID_BUILD) return true;
  if (!ALLOW_FORCE || typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(FORCE_ANDROID_UI_KEY) === "1";
  } catch {
    return false;
  }
}
