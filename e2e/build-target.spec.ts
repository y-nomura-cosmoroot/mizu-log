import { expect, test } from "@playwright/test";
import { openApp } from "./helpers";

/**
 * Web ビルドと Android ビルドの出し分け（next.config.ts の BUILD_TARGET / src/native/buildTarget.ts）。
 * E2E は Web ビルドなので、Web 版だけにあるものが残っていることを確かめる。
 * Android ビルドの中身（out/ に api が無いこと）は `npm run build:android` の結果で確かめる
 */
test.describe("ビルド先の出し分け（Web ビルド）", () => {
  test("OCR の API ルート（route.web.ts）が Web ビルドに含まれている", async ({ request }) => {
    // 画像なしで呼ぶ。キー未設定なら 500、設定済みなら 400（Groq は呼ばれない）。
    // ルートが消えていれば 404/405 になる
    const res = await request.post("/api/ocr", { data: {} });
    expect([404, 405]).not.toContain(res.status());
  });

  test("カメラから薬を追加するボタンが Web 版のマスタ編集に出る", async ({ page }) => {
    await openApp(page, undefined, "/?tab=meds");
    await page.getByTestId("toggle-master").click();
    await expect(page.getByTestId("add-medicine-camera")).toBeVisible();
  });

  test("フラグが無ければ Android 専用の画面（通知設定）は出ない", async ({ page }) => {
    await openApp(page, undefined, "/?tab=meds");
    await page.getByTestId("toggle-master").click();
    await expect(page.getByTestId("timing-master-row-朝")).toBeVisible();
    await expect(page.getByTestId("timing-reminder-朝")).toHaveCount(0);
  });
});
