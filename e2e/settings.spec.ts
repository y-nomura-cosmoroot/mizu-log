import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { enableAndroidUi, openApp } from "./helpers";

/**
 * せっていタブ（ボトムナビの右端）。中身は通知の状態パネル（Android 版だけ）と、
 * きろくのバックアップ・復元（Web 版・Android 版の両方）。日付・時間と関係がないので、
 * ヘッダーの日付ナビ・時間ナビ・「今日に戻る」は出さない
 */
test.describe("せっていタブ", () => {
  test("ナビの右端から開け、URL に残り、ヘッダーは日付・時間のナビを出さない", async ({ page }) => {
    await openApp(page);
    const navOrder = await page
      .locator('[data-testid^="nav-"]')
      .evaluateAll((els) => els.map((el) => el.getAttribute("data-testid")));
    expect(navOrder).toEqual(["nav-home", "nav-input", "nav-meds", "nav-history", "nav-settings"]);

    await page.getByTestId("nav-settings").click();
    await expect(page.getByTestId("settings-tab")).toBeVisible();
    await expect(page).toHaveURL(/[?&]tab=settings\b/);
    await expect(page.getByTestId("date-label")).toHaveCount(0);
    await expect(page.getByTestId("sel-hour-toggle")).toHaveCount(0);
    await expect(page.getByTestId("go-today")).toHaveCount(0);

    // 再読み込みしても せっていタブのまま
    await page.reload();
    await expect(page.getByTestId("settings-tab")).toBeVisible();

    // ほかのタブに戻ると日付ナビが戻る
    await page.getByTestId("nav-home").click();
    await expect(page.getByTestId("date-label")).toBeVisible();
    await expect(page.getByTestId("sel-hour-toggle")).toBeVisible();
  });

  test("Web 版: バックアップのパネルだけが出て、通知のパネル（水分のおしらせを含む）は出ない", async ({ page }) => {
    await openApp(page, undefined, "/?tab=settings");
    await expect(page.getByTestId("backup-panel")).toBeVisible();
    await expect(page.getByTestId("backup-export")).toHaveText("きろくをバックアップ");
    await expect(page.getByTestId("backup-import")).toHaveText("きろくをバックアップから復元");
    await expect(page.getByTestId("notif-panel")).toHaveCount(0);
    await expect(page.getByTestId("water-reminder-toggle")).toHaveCount(0);
    // Web 版には版が無いので、バージョンも出さない
    await expect(page.getByTestId("app-version")).toHaveCount(0);
  });

  test("Android の画面: いちばん下に android/app/build.gradle の versionName を「バージョン ◯」で出す", async ({ page }) => {
    const gradle = readFileSync(path.join(process.cwd(), "android/app/build.gradle"), "utf8");
    const versionName = /versionName\s+"([^"]+)"/.exec(gradle)?.[1];
    expect(versionName).toBeTruthy();

    await enableAndroidUi(page);
    await openApp(page, undefined, "/?tab=settings");
    await expect(page.getByTestId("app-version")).toHaveText(`バージョン ${versionName}`);
    // バックアップの欄より下
    const backupBox = await page.getByTestId("backup-panel").boundingBox();
    const versionBox = await page.getByTestId("app-version").boundingBox();
    expect(backupBox!.y).toBeLessThan(versionBox!.y);
  });

  test("Android の画面: 通知のパネルは せっていタブに出て、マスタ編集には出ない", async ({ page }) => {
    await enableAndroidUi(page);
    await openApp(page, undefined, "/?tab=settings");
    await expect(page.getByTestId("notif-panel")).toBeVisible();
    await expect(page.getByTestId("backup-panel")).toBeVisible();
    // 通知パネル → バックアップの順
    const notifBox = await page.getByTestId("notif-panel").boundingBox();
    const backupBox = await page.getByTestId("backup-panel").boundingBox();
    expect(notifBox!.y).toBeLessThan(backupBox!.y);

    await page.getByTestId("nav-meds").click();
    await page.getByTestId("toggle-master").click();
    // タイミングごとの通知設定はマスタ編集に残る
    await expect(page.getByTestId("timing-reminder-朝")).toBeVisible();
    await expect(page.getByTestId("notif-panel")).toHaveCount(0);
  });

  test("Android の画面: 「水分のおしらせ」は初期オン、オフにすると再読み込みしてもオフ", async ({ page }) => {
    await enableAndroidUi(page);
    await openApp(page, undefined, "/?tab=settings");
    const toggle = page.getByTestId("water-reminder-toggle");
    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("notif-panel")).toContainText(
      "最後に水分を とってから 3時間たったら おしらせします（22時〜7時は 出しません）"
    );

    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    expect(await page.evaluate(() => localStorage.getItem("mizu-log.waterReminder"))).toBe("0");
    await page.reload();
    await expect(page.getByTestId("water-reminder-toggle")).toHaveAttribute("aria-checked", "false");

    // オンに戻すと端末の設定から消える（無い = オン）
    await page.getByTestId("water-reminder-toggle").click();
    await expect(page.getByTestId("water-reminder-toggle")).toHaveAttribute("aria-checked", "true");
    expect(await page.evaluate(() => localStorage.getItem("mizu-log.waterReminder"))).toBeNull();
  });
});
