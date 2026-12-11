import { expect, test, type Page } from "@playwright/test";
import { HEALTH_SAMPLES, enableAndroidUi, openApp, setFakeHealth } from "./helpers";
import { openSeeded } from "./visual-helpers";

/**
 * ヘルスコネクトの値を見る（Android 版・表示だけ。docs/plans/07）。
 * Web ビルドで Android の画面を出し（enableAndroidUi）、localStorage の偽物（setFakeHealth）から読ませる。
 * 本物の許可画面・読み取りはエミュレーターで手で確かめる
 */

const HC_MARK = { name: "ヘルスコネクトの値" } as const;

async function goPrevDays(page: Page, n: number) {
  for (let i = 0; i < n; i++) await page.getByTestId("prev-day").click();
}

test.describe("ヘルスコネクト: せってい", () => {
  test("初期はオフ。オンにすると許可され、再読み込みしても残る。オフに戻せる", async ({ page }) => {
    await enableAndroidUi(page);
    await setFakeHealth(page, { samples: HEALTH_SAMPLES });
    await openApp(page, undefined, "/?tab=settings");

    // 通知 → ヘルスコネクト → バックアップ の順
    const ys = await Promise.all(
      ["notif-panel", "health-panel", "backup-panel"].map(
        async (id) => (await page.getByTestId(id).boundingBox())!.y
      )
    );
    expect(ys).toEqual([...ys].sort((a, b) => a - b));

    const toggle = page.getByTestId("health-toggle");
    await expect(toggle).toHaveAttribute("data-on", "false");
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    await expect(page.getByTestId("health-status")).toHaveCount(0);

    await toggle.click();
    await expect(toggle).toHaveAttribute("data-on", "true");
    await expect(page.getByTestId("health-status")).toHaveAttribute("data-state", "ok");
    await expect(page.getByTestId("health-status")).toHaveText("✅ 許可されています");
    await expect(page.getByTestId("health-history-note")).toHaveCount(0);

    await page.reload();
    await expect(toggle).toHaveAttribute("data-on", "true");
    await expect(page.getByTestId("health-status")).toHaveAttribute("data-state", "ok");

    await toggle.click();
    await expect(toggle).toHaveAttribute("data-on", "false");
    await expect(page.getByTestId("health-status")).toHaveCount(0);
    await page.reload();
    await expect(toggle).toHaveAttribute("data-on", "false");
  });

  test("1つも許可されなければオフに戻り、理由と「設定をひらく」を出す", async ({ page }) => {
    await enableAndroidUi(page);
    await setFakeHealth(page, { granted: [], samples: HEALTH_SAMPLES });
    await openApp(page, undefined, "/?tab=settings");

    await page.getByTestId("health-toggle").click();
    await expect(page.getByTestId("health-status")).toHaveAttribute("data-state", "denied");
    await expect(page.getByTestId("health-status")).toHaveText("⚠️ 許可されていません");
    await expect(page.getByTestId("health-toggle")).toHaveAttribute("data-on", "false");
    await expect(page.getByTestId("health-open-settings")).toBeVisible();

    // オフのままなので、入力画面には出ない
    await page.getByTestId("nav-input").click();
    await expect(page.getByTestId("vital-last-temp")).toHaveCount(0);
  });

  test("ヘルスコネクトが無い端末では「この端末では 使えません」でオフのまま", async ({ page }) => {
    await enableAndroidUi(page);
    await setFakeHealth(page, { available: false });
    await openApp(page, undefined, "/?tab=settings");

    await page.getByTestId("health-toggle").click();
    await expect(page.getByTestId("health-status")).toHaveAttribute("data-state", "unavailable");
    await expect(page.getByTestId("health-status")).toHaveText("この端末では 使えません");
    await expect(page.getByTestId("health-toggle")).toHaveAttribute("data-on", "false");
  });

  test("30日より前を読む許可が無いときは一言出す", async ({ page }) => {
    await enableAndroidUi(page);
    await setFakeHealth(page, { history: "denied", samples: HEALTH_SAMPLES });
    await openApp(page, undefined, "/?tab=settings");

    await page.getByTestId("health-toggle").click();
    await expect(page.getByTestId("health-status")).toHaveAttribute("data-state", "ok");
    await expect(page.getByTestId("health-history-note")).toHaveText("30日より前の値は 読めません");
  });
});

test.describe("ヘルスコネクト: バイタル入力画面", () => {
  test("ヘルスコネクトの方が新しければ 🔗 付きでその値、体の絵もその値。記録すればみずログの値に戻る", async ({
    page,
  }) => {
    await enableAndroidUi(page);
    await setFakeHealth(page, { samples: HEALTH_SAMPLES }, { on: true });
    await openApp(page, undefined, "/?tab=input");

    const temp = page.getByTestId("vital-last-temp");
    await expect(temp).toHaveAttribute("data-source", "health");
    await expect(temp).toContainText("14時の記録");
    await expect(temp).toContainText("37.4℃");
    await expect(temp.getByRole("img", HC_MARK)).toHaveCount(1);
    // 体の絵・チップも 🔗 の値（37.4℃ = 微熱）
    await expect(page.getByTestId("temp-status-chip")).toHaveText("微熱");
    await expect(page.getByTestId("body-figure")).toHaveAttribute("data-fever", "mild");

    await expect(page.getByTestId("vital-last-bp")).toHaveAttribute("data-source", "health");
    await expect(page.getByTestId("vital-last-bp")).toContainText("11時の記録125/80");
    await expect(page.getByTestId("vital-last-pulse")).toContainText("15時の記録68回/分");
    await expect(page.getByTestId("vital-last-weight")).toContainText("7時の記録60.8kg");

    // みずログに 15:00 で体温を記録 → 14:20 のヘルスコネクトより新しいので、みずログの値（🔗 なし）
    await page.getByTestId("vital-temp-select").selectOption("36.5");
    await page.getByTestId("vital-save").click();
    await expect(temp).toHaveAttribute("data-source", "app");
    await expect(temp).toContainText("15時の記録");
    await expect(temp).toContainText("36.5℃");
    await expect(temp.getByRole("img", HC_MARK)).toHaveCount(0);
    await expect(page.getByTestId("temp-status-chip")).toHaveText("平熱");
    // ほかの項目はヘルスコネクトのまま
    await expect(page.getByTestId("vital-last-weight")).toHaveAttribute("data-source", "health");
  });

  test("表示中の日の値だけを出す（前の日を見ているときに、その日に無い項目は出さない）", async ({
    page,
  }) => {
    await enableAndroidUi(page);
    await setFakeHealth(page, { samples: HEALTH_SAMPLES }, { on: true });
    await openApp(page, undefined, "/?tab=input");
    await expect(page.getByTestId("vital-last-weight")).toBeVisible();

    await goPrevDays(page, 1); // 8/13
    await expect(page.getByTestId("vital-last-temp")).toContainText("20時の記録37.8℃");
    await expect(page.getByTestId("vital-last-pulse")).toContainText("20時の記録74回/分");
    await expect(page.getByTestId("vital-last-weight")).toHaveCount(0);
    await expect(page.getByTestId("vital-last-bp")).toHaveCount(0);
  });
});

test.describe("ヘルスコネクト: りれき（バイタル）", () => {
  test("時間の行に 🔗 付きで並び、なおす・けすは出さない。心拍数は1時間に1つ", async ({ page }) => {
    await enableAndroidUi(page);
    await setFakeHealth(page, { samples: HEALTH_SAMPLES }, { on: true });
    await openSeeded(page, "/?tab=history&sub=vital");

    // 9時: 体温 36.9 と 心拍数（9:10 の 70 は間引かれ、9:50 の 80 だけ）
    const row9 = page.getByTestId("vital-hour-row-9");
    await expect(row9).toContainText("36.9");
    await expect(row9).toContainText("80");
    await expect(row9).not.toContainText("70");
    await expect(row9).toContainText("2件");
    await expect(row9.getByRole("img", HC_MARK)).toHaveCount(2);

    await row9.click();
    const items = page.getByTestId("health-item");
    await expect(items).toHaveCount(2);
    await expect(items.nth(0)).toContainText("9:30");
    await expect(items.nth(1)).toContainText("9:50");
    await expect(items.getByRole("button")).toHaveCount(0);
    await row9.click();

    // 15時: シードの記録（15:00 体温38.5・脈120）＋ 15:05 の心拍数 68 → まとめの脈は 68 に 🔗、体温は 🔗 なし
    const row15 = page.getByTestId("vital-hour-row-15");
    await expect(row15).toContainText("38.5");
    await expect(row15).toContainText("68");
    await expect(row15).not.toContainText("120");
    await expect(row15.getByRole("img", HC_MARK)).toHaveCount(1);
    await expect(row15).toContainText("3件"); // みずログ1 + ヘルスコネクト1 + 便1

    await row15.click();
    await expect(page.getByTestId("vital-item")).toHaveCount(1);
    await expect(page.getByTestId("vital-item").getByRole("button", { name: "なおす" })).toBeVisible();
    await expect(page.getByTestId("health-item")).toHaveCount(1);
    await expect(page.getByTestId("health-item")).toContainText("15:05");
    await expect(page.getByTestId("health-item").getByRole("button")).toHaveCount(0);
  });

  test("同じ月の別の日・前の月へ移っても、その日の値が出る", async ({ page }) => {
    await enableAndroidUi(page);
    await setFakeHealth(page, { samples: HEALTH_SAMPLES }, { on: true });
    await openApp(page, undefined, "/?tab=history&sub=vital");
    await expect(page.getByTestId("vital-hour-row-7")).toContainText("60.8");

    await goPrevDays(page, 1); // 8/13（同じ月）
    await expect(page.getByTestId("vital-hour-row-20")).toContainText("37.8");
    await expect(page.getByTestId("vital-hour-row-20")).toContainText("74");

    await goPrevDays(page, 13); // 7/31（前の月）
    await expect(page.getByTestId("date-label")).toContainText("7/31");
    await expect(page.getByTestId("vital-hour-row-7")).toContainText("61.5");
  });
});

test.describe("ヘルスコネクト: 出さないとき", () => {
  test("オフなら、偽物があっても入力画面・りれきに出さない", async ({ page }) => {
    await enableAndroidUi(page);
    await setFakeHealth(page, { samples: HEALTH_SAMPLES });
    await openApp(page, undefined, "/?tab=input");
    await expect(page.getByTestId("vital-last-temp")).toHaveCount(0);

    await page.getByTestId("nav-history").click();
    await page.getByTestId("hist-sub-vital").click();
    await expect(page.getByTestId("vital-hist-empty")).toBeVisible();
  });

  test("Web 版（Android の画面でない）では、オンの印と偽物があってもパネルも値も出さない", async ({
    page,
  }) => {
    await setFakeHealth(page, { samples: HEALTH_SAMPLES }, { on: true });
    await openApp(page, undefined, "/?tab=settings");
    await expect(page.getByTestId("backup-panel")).toBeVisible();
    await expect(page.getByTestId("health-panel")).toHaveCount(0);

    await page.getByTestId("nav-input").click();
    await expect(page.getByTestId("vital-temp-select")).toBeVisible();
    await expect(page.getByTestId("vital-last-temp")).toHaveCount(0);
  });
});
