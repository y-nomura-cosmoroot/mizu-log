import { expect, test } from "@playwright/test";
import { HEALTH_SAMPLES, T0, enableAndroidUi, pauseOnHome, setFakeHealth } from "./helpers";
import {
  ALL_CHECKED_SEED,
  DUE_CHOICE_SEED,
  REMINDER_SEED,
  SEED,
  openSeeded,
} from "./visual-helpers";

// インラインstyle→CSSデザイントークン+CSS Modules 移行の視覚回帰スイート。
// ベースラインは移行前のHEADで生成し、各移行バッチ後に差分ゼロを確認した。
// 2026-09: 記録日=暦日化（帯 0〜7/8〜15/16〜23時、時刻ドロップダウンは 0〜23時 の1ブロック）と
// タイミングの曜日チップ追加（meds-master で ねる前=月水金 の OFF チップを撮る）に合わせて
// ベースラインを再生成した（rebaseline）。シードは visual-helpers.ts（version: 3）。
// 以後は意図したUI変更のときだけベースラインを更新する。
// 実行: npx playwright test --project=visual
// ベースライン更新: npx playwright test --project=visual --update-snapshots

// ホームの猫の吹き出し（飲み忘れ・水分を）は2つあると5秒ごとに入れ替わる（PetRow）。
// 撮っている途中で変わらないよう、時計を止めてからホームを開き直す（かならず最初の「飲み忘れ」）
test.describe("視覚回帰: home", () => {
  test("home-seeded", async ({ page }) => {
    await openSeeded(page);
    await pauseOnHome(page);
    await expect(page).toHaveScreenshot("home-seeded.png", { fullPage: true });
  });

  test("home-empty", async ({ page }) => {
    await openSeeded(page, "/", null);
    await pauseOnHome(page);
    await expect(page).toHaveScreenshot("home-empty.png", { fullPage: true });
  });

  // Android 専用: おしらせの時刻（朝8:00・昼12:00）から30分すぎても のんでいない → 猫が ぐったり
  test("home-limp", async ({ page }) => {
    await enableAndroidUi(page);
    await openSeeded(page, "/", DUE_CHOICE_SEED);
    await pauseOnHome(page);
    await expect(page.getByTestId("icon-cat")).toHaveAttribute("data-mood", "limp");
    await expect(page).toHaveScreenshot("home-limp.png", { fullPage: true });
  });

  test("home-hour-dropdown", async ({ page }) => {
    await openSeeded(page);
    await pauseOnHome(page);
    await page.getByTestId("sel-hour-toggle").click();
    await expect(page.getByTestId("hour-dropdown")).toBeVisible();
    await expect(page).toHaveScreenshot("home-hour-dropdown.png", { fullPage: true });
  });

  test("home-calendar", async ({ page }) => {
    await openSeeded(page);
    await pauseOnHome(page);
    await page.getByTestId("date-label").click();
    await expect(page.getByTestId("calendar-popup")).toBeVisible();
    await expect(page).toHaveScreenshot("home-calendar.png", { fullPage: true });
  });

  test("home-toast", async ({ page }) => {
    await openSeeded(page);
    // トーストが自然消滅しないよう偽クロックを停止してから記録する。
    // install(T0)後もクロックは実時間で進むため、確実に未来になる1分後で止める
    await page.clock.pauseAt(new Date(T0.getTime() + 60_000));
    await page.getByTestId("quick-water-150").click();
    await expect(page.getByTestId("toast")).toBeVisible();
    await expect(page).toHaveScreenshot("home-toast.png");
  });
});

test.describe("視覚回帰: input", () => {
  test("input-seeded", async ({ page }) => {
    await openSeeded(page, "/?tab=input");
    await expect(page).toHaveScreenshot("input-seeded.png", { fullPage: true });
  });

  test("input-empty", async ({ page }) => {
    await openSeeded(page, "/?tab=input", null);
    await expect(page).toHaveScreenshot("input-empty.png", { fullPage: true });
  });

  test("input-variant-normal", async ({ page }) => {
    await openSeeded(page, "/?tab=input", null);
    await page.getByTestId("vital-temp-select").selectOption("36.5");
    await expect(page.getByTestId("temp-status-chip")).toHaveText("平熱");
    await expect(page).toHaveScreenshot("input-variant-normal.png", { fullPage: true });
  });

  test("input-variant-mild", async ({ page }) => {
    await openSeeded(page, "/?tab=input", null);
    await page.getByTestId("vital-temp-select").selectOption("37.2");
    await expect(page.getByTestId("temp-status-chip")).toHaveText("微熱");
    await expect(page).toHaveScreenshot("input-variant-mild.png", { fullPage: true });
  });

  test("input-variant-low", async ({ page }) => {
    await openSeeded(page, "/?tab=input", null);
    await page.getByTestId("vital-temp-select").selectOption("34.0");
    await page.getByTestId("vital-bp-sys").fill("85");
    await page.getByTestId("vital-pulse").fill("50");
    await page.getByTestId("vital-weight").fill("40");
    await expect(page.getByTestId("temp-status-chip")).toHaveText("低体温");
    await expect(page).toHaveScreenshot("input-variant-low.png", { fullPage: true });
  });

  // Android 専用の画面: ヘルスコネクトの値（🔗 付き）を「◯時の記録」に出す。体の絵も 37.4℃（微熱）
  test("input-health", async ({ page }) => {
    await enableAndroidUi(page);
    await setFakeHealth(page, { samples: HEALTH_SAMPLES }, { on: true });
    await openSeeded(page, "/?tab=input", null);
    // 体温・血圧・体重は月の読み取り、心拍数は日の読み取り。両方そろってから撮る
    await expect(page.getByTestId("vital-last-weight")).toHaveAttribute("data-source", "health");
    await expect(page.getByTestId("vital-last-pulse")).toHaveAttribute("data-source", "health");
    await expect(page).toHaveScreenshot("input-health.png", { fullPage: true });
  });
});

test.describe("視覚回帰: meds", () => {
  test("meds-seeded", async ({ page }) => {
    await openSeeded(page, "/?tab=meds");
    await expect(page).toHaveScreenshot("meds-seeded.png", { fullPage: true });
  });

  test("meds-master", async ({ page }) => {
    await openSeeded(page, "/?tab=meds");
    await page.getByTestId("toggle-master").click();
    await expect(page.getByTestId("add-medicine")).toBeVisible();
    await expect(page).toHaveScreenshot("meds-master.png", { fullPage: true });
  });

  // Android 専用の画面: 通知設定の3状態、カメラボタンなし（通知の状態パネルは せっていタブ）
  test("meds-master-reminders", async ({ page }) => {
    await enableAndroidUi(page);
    await openSeeded(page, "/?tab=meds", REMINDER_SEED);
    await page.getByTestId("toggle-master").click();
    await expect(page.getByTestId("timing-reminder-晩")).toBeVisible();
    await expect(page).toHaveScreenshot("meds-master-reminders.png", { fullPage: true });
  });

  // Android 専用の画面: おしらせの時刻を過ぎたら「8:00 に（緑）」「いま」の2択。おしらせ前・なしは「のんだ！」1つ
  test("meds-due-choice", async ({ page }) => {
    await enableAndroidUi(page);
    await openSeeded(page, "/?tab=meds", DUE_CHOICE_SEED);
    await expect(page.getByTestId("drank-due-btn-昼")).toBeVisible();
    await expect(page).toHaveScreenshot("meds-due-choice.png", { fullPage: true });
  });
});

test.describe("視覚回帰: history", () => {
  test("history-water", async ({ page }) => {
    await openSeeded(page, "/?tab=history&sub=water");
    await expect(page).toHaveScreenshot("history-water.png", { fullPage: true });
  });

  test("history-water-open", async ({ page }) => {
    await openSeeded(page, "/?tab=history&sub=water");
    await page.getByTestId("hour-row-15").click();
    await expect(page.getByTestId("intake-item").first()).toBeVisible();
    await expect(page).toHaveScreenshot("history-water-open.png", { fullPage: true });
  });

  test("history-vital-open", async ({ page }) => {
    await openSeeded(page, "/?tab=history&sub=vital");
    await page.getByTestId("vital-hour-row-15").click();
    await expect(page.getByTestId("vital-item").first()).toBeVisible();
    await expect(page).toHaveScreenshot("history-vital-open.png", { fullPage: true });
  });

  // Android 専用の画面: ヘルスコネクトの値を時間の行に 🔗 付きで並べる（15時はみずログと混ざる）
  test("history-vital-health", async ({ page }) => {
    await enableAndroidUi(page);
    await setFakeHealth(page, { samples: HEALTH_SAMPLES }, { on: true });
    await openSeeded(page, "/?tab=history&sub=vital");
    await expect(page.getByTestId("vital-hour-row-7")).toBeVisible();
    await page.getByTestId("vital-hour-row-15").click();
    await expect(page.getByTestId("health-item")).toBeVisible();
    await expect(page).toHaveScreenshot("history-vital-health.png", { fullPage: true });
  });

  test("history-vital-empty", async ({ page }) => {
    await openSeeded(page, "/?tab=history&sub=vital", null);
    await expect(page.getByTestId("vital-hist-empty")).toBeVisible();
    await expect(page).toHaveScreenshot("history-vital-empty.png", { fullPage: true });
  });

  test("history-meds-ng", async ({ page }) => {
    await openSeeded(page, "/?tab=history&sub=meds");
    await page.getByTestId("meds-hour-row-8").click();
    await expect(page.getByTestId("med-check-item").first()).toBeVisible();
    await expect(page).toHaveScreenshot("history-meds-ng.png", { fullPage: true });
  });

  test("history-meds-ok", async ({ page }) => {
    await openSeeded(page, "/?tab=history&sub=meds", ALL_CHECKED_SEED);
    await expect(page.getByTestId("meds-result-card")).toHaveAttribute("data-ok", "true");
    await expect(page).toHaveScreenshot("history-meds-ok.png", { fullPage: true });
  });

  test("history-monthly", async ({ page }) => {
    await openSeeded(page, "/?tab=history");
    await page.getByTestId("toggle-monthly").click();
    await expect(page.getByTestId("month-row-2026-08-14")).toBeVisible();
    await expect(page).toHaveScreenshot("history-monthly.png", { fullPage: true });
  });
});

test.describe("視覚回帰: settings", () => {
  // Web 版: バックアップのパネルだけ
  test("settings-web", async ({ page }) => {
    await openSeeded(page, "/?tab=settings");
    await expect(page.getByTestId("backup-panel")).toBeVisible();
    await expect(page).toHaveScreenshot("settings-web.png", { fullPage: true });
  });

  // Android 専用の画面: 通知の状態パネル（Web ビルドなので「Web では 通知は でません」の案内つき。
  // 下に「水分のおしらせ」のスイッチ）＋ヘルスコネクト（オフ）＋バックアップ＋バージョン。
  // バージョンの字は版を上げるたびに変わるので塗りつぶして比べる（中身は settings.spec.ts で確かめる）
  test("settings-android", async ({ page }) => {
    await enableAndroidUi(page);
    await openSeeded(page, "/?tab=settings");
    await expect(page.getByTestId("notif-panel")).toBeVisible();
    await expect(page.getByTestId("app-version")).toBeVisible();
    await expect(page).toHaveScreenshot("settings-android.png", {
      fullPage: true,
      mask: [page.getByTestId("app-version")],
    });
  });

  // 復元の確認欄（シードの中身を exportedAt 固定のファイルにして選ぶ）
  test("settings-restore-confirm", async ({ page }) => {
    await openSeeded(page, "/?tab=settings");
    const backup = { app: "mizu-log", kind: "export", exportedAt: "2026-08-14T15:00", ...SEED };
    const choosing = page.waitForEvent("filechooser");
    await page.getByTestId("backup-import").click();
    await (await choosing).setFiles({
      name: "mizu-log-20260814-1500.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(backup), "utf8"),
    });
    await expect(page.getByTestId("backup-confirm")).toBeVisible();
    await expect(page).toHaveScreenshot("settings-restore-confirm.png", { fullPage: true });
  });
});

test.describe("視覚回帰: シート", () => {
  test("edit-sheet-ml", async ({ page }) => {
    await openSeeded(page, "/?tab=history&sub=water");
    await page.getByTestId("hour-row-15").click();
    await page
      .getByTestId("intake-item")
      .nth(0)
      .getByRole("button", { name: "なおす" })
      .click();
    await expect(page.getByTestId("edit-sheet")).toBeVisible();
    await expect(page).toHaveScreenshot("edit-sheet-ml.png");
  });

  test("edit-sheet-vital", async ({ page }) => {
    await openSeeded(page, "/?tab=history&sub=vital");
    await page.getByTestId("vital-hour-row-15").click();
    await page
      .getByTestId("vital-item")
      .nth(0)
      .getByRole("button", { name: "なおす" })
      .click();
    await expect(page.getByTestId("edit-sheet")).toBeVisible();
    await expect(page).toHaveScreenshot("edit-sheet-vital.png");
  });
});
