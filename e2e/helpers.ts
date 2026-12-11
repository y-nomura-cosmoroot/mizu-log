import { expect, type Page } from "@playwright/test";

/**
 * 基準時刻: 2026-08-14(金) 15:00 JST → 記録日 2026-08-14
 * （記録日=暦日。15時=帯2(8〜15時)。金曜であることに曜日テスト(meds.spec)が依存する）
 */
export const T0 = new Date("2026-08-14T15:00:00+09:00");

/**
 * Android 専用の画面（通知設定。カメラボタンは消える）を Web ビルドで出すフラグを立てる。
 * src/native/buildTarget.ts の FORCE_ANDROID_UI_KEY。アプリを開く（openApp / openSeeded）より前に呼ぶ
 */
export async function enableAndroidUi(page: Page) {
  await page.addInitScript(() => localStorage.setItem("mizu-log.forceAndroidUi", "1"));
}

/**
 * 時刻を固定してアプリを開き、初期描画を待つ。
 * せっていタブでは日付（date-label）が出ないので、どのタブでも出るボトムナビで待つ
 * （AppShell はハイドレーション後にヘッダー・本文・ナビを同時に描画する）
 */
export async function openApp(page: Page, time: Date = T0, path = "/") {
  await page.clock.install({ time });
  await page.goto(path);
  await expect(page.getByTestId("nav-home")).toBeVisible();
}
