import { expect, test, type Page } from "@playwright/test";
import { enableAndroidUi, openApp, pauseClock, pauseOnHome } from "./helpers";
import { DUE_CHOICE_SEED, openSeeded } from "./visual-helpers";

// ホームの猫（PetRow / IconCat）。動きそのものは animations.spec.ts、見た目は visual.spec.ts が見る。
// ここでは 吹き出しの出し方・段の高さ・ぐったりの判定（おしらせの時刻+30分）を確かめる

/** 2026-08-14(金) の hh:mm（日本時間） */
const at = (hm: string) => new Date(`2026-08-14T${hm}:00+09:00`);

/** 猫の段の上端から、水のパネルの「今日の合計」までの縦の距離（スクロールしても変わらない） */
async function panelOffset(page: Page): Promise<number> {
  const row = await page.getByTestId("pet-row").boundingBox();
  const total = await page.getByTestId("water-day-total").boundingBox();
  return total!.y - row!.y;
}

test.describe("ホームの猫", () => {
  test("吹き出しが2つなら 飲み忘れ → 水分 の順に5秒ごとに入れ替わる", async ({ page }) => {
    // T0=15:00・記録なし: 朝昼晩がまだ + 0時から飲んでいない（促す）
    await openApp(page);
    await pauseOnHome(page);
    const meds = page.getByTestId("med-alert-banner");
    const advice = page.getByTestId("intake-advice-bubble");

    await expect(meds).toContainText("朝・昼・晩 がまだです");
    await expect(advice).toHaveCount(0);

    await page.clock.runFor(5_000);
    await expect(advice).toBeVisible();
    await expect(advice).toHaveAttribute("data-state", "urge");
    await expect(meds).toHaveCount(0);

    await page.clock.runFor(5_000);
    await expect(meds).toBeVisible();
    await expect(advice).toHaveCount(0);
  });

  test("吹き出しが 2つ・1つ・なし でも下のパネルの位置は変わらない", async ({ page }) => {
    // フォントを読み込んでから測る（パネルの中身は縦の中央寄せなので、代わりのフォントだと位置が数px ずれる）
    await openSeeded(page, "/", null, at("16:30"));
    await pauseOnHome(page);
    const meds = page.getByTestId("med-alert-banner");
    const advice = page.getByTestId("intake-advice-bubble");

    // 2つ: 飲み忘れ（朝昼晩）+ 水分を（0時から飲んでいない）
    await expect(meds).toBeVisible();
    await page.clock.runFor(5_000);
    await expect(advice).toBeVisible();
    const two = await panelOffset(page);

    // 1つ: いま飲むと「水分を」が消える（16時台に入って60分たつまではペースを見ない）
    await page.getByTestId("quick-water-100").click();
    await expect(advice).toHaveCount(0);
    await expect(meds).toBeVisible();
    const one = await panelOffset(page);

    // なし: 朝昼晩をのんだ
    await page.getByTestId("nav-meds").click();
    for (const name of ["朝", "昼", "晩"]) await page.getByTestId(`drank-btn-${name}`).click();
    await expect(page.getByTestId("meds-progress")).toHaveText("3 / 3 かんりょう");
    await page.getByTestId("nav-home").click();
    await expect(page.getByTestId("pet-row")).toBeVisible();
    await expect(meds).toHaveCount(0);
    await expect(advice).toHaveCount(0);
    const none = await panelOffset(page);

    expect(one).toBe(two);
    expect(none).toBe(two);
  });

  // DUE_CHOICE_SEED: 朝=8:00・昼=12:00・晩=おしらせなし・ねる前=21:30（金曜は のむ日）。のんだ記録なし。
  // 8時台は 6:00 に飲んでから3時間たっておらず、帯に入って60分前なので水分の吹き出しは出ない（猫は remind）
  test("Android: おしらせの30分後に ぐったりし、のんだら戻る", async ({ page }) => {
    await enableAndroidUi(page);
    await openSeeded(page, "/", DUE_CHOICE_SEED, at("08:29"));
    await pauseClock(page);
    const cat = page.getByTestId("pet-row").getByTestId("icon-cat");

    // 8:29: 朝(8:00)から30分たっていない
    await expect(cat).toHaveAttribute("data-mood", "remind");

    // 1分ごとに確かめ直す → 8:30 を過ぎると ぐったり
    await page.clock.runFor(120_000);
    await expect(cat).toHaveAttribute("data-mood", "limp");

    // 朝をのむと すぐ戻る（昼の12:00はまだ先）
    await page.getByTestId("nav-meds").click();
    await page.getByTestId("drank-btn-朝").click();
    await page.getByTestId("nav-home").click();
    await expect(cat).toHaveAttribute("data-mood", "remind");
  });

  test("Android: おしらせのない おくすりは ぐったりの数に入らない", async ({ page }) => {
    await enableAndroidUi(page);
    // 23:00: 晩（おしらせなし）だけ まだ
    await openSeeded(
      page,
      "/",
      {
        ...DUE_CHOICE_SEED,
        state: { ...DUE_CHOICE_SEED.state, medChecks: { "2026-08-14": { 朝: 8, 昼: 12, ねる前: 21 } } },
      },
      at("23:00")
    );
    await pauseClock(page);

    await expect(page.getByTestId("med-alert-banner")).toContainText("晩 がまだです");
    await expect(page.getByTestId("icon-cat")).toHaveAttribute("data-mood", "remind");
  });

  test("Web 版は おしらせが無いので ぐったりしない", async ({ page }) => {
    // enableAndroidUi なし。朝(8:00)の30分後でも ぐったりしない
    await openSeeded(page, "/", DUE_CHOICE_SEED, at("08:31"));
    await pauseClock(page);

    await expect(page.getByTestId("med-alert-banner")).toBeVisible();
    await expect(page.getByTestId("icon-cat")).toHaveAttribute("data-mood", "remind");
  });
});
