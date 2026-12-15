import { expect, test, type Locator } from "@playwright/test";
import { openApp } from "./helpers";
import { ALL_CHECKED_SEED, openSeeded } from "./visual-helpers";

// CSS Modules は animation 名をモジュールスコープでハッシュ化するため、keyframes が
// 解決できないとアニメーションは「黙って」動かなくなる（グローバル keyframes を
// モジュールから参照して全アニメが止まった事故の再発防止）。
// 視覚回帰(visual)は animations:"disabled" で撮影するため動作有無を検知できない。
// ここでは Web Animations API（getAnimations / animationstart）で
// 「実際に走っている」ことを検証する。keyframes が未解決なら Animation は生成されない。

/** 要素（childSelector指定時はその子孫）上で実行中のアニメーション数 */
function runningCount(locator: Locator, childSelector: string | null = null): Promise<number> {
  return locator.evaluate((el, sel) => {
    const target = sel ? el.querySelector(sel) : el;
    if (!target) return 0;
    return target.getAnimations().filter((a) => a.playState === "running").length;
  }, childSelector);
}

/**
 * 要素と子孫で実行中の CSS アニメーションの名前（CSS Modules がハッシュを付けるので、確かめるときは部分一致で）。
 * 待ち時間（delay）中のものも playState は running
 */
function runningNames(locator: Locator): Promise<string[]> {
  return locator.evaluate((el) =>
    el
      .getAnimations({ subtree: true })
      .filter((a) => a.playState === "running")
      .map((a) => (a as CSSAnimation).animationName ?? "")
  );
}

test.describe("アニメーション実動作", () => {
  test("ホーム: タンクの波が両タンクとも動いている（横流し2層+ボブ2層）", async ({ page }) => {
    const waveCount = (testId: string) =>
      page.getByTestId(testId).evaluate((el) =>
        Array.from(el.querySelectorAll("*")).reduce(
          (n, node) =>
            n + node.getAnimations().filter((a) => a.playState === "running").length,
          0
        )
      );
    await openApp(page);
    await expect.poll(() => waveCount("water-tank")).toBe(4);
    await expect.poll(() => waveCount("urine-tank")).toBe(4);
  });

  test("ホーム: 猫が待機の動き（ぺろぺろ）をしている", async ({ page }) => {
    // 吹き出しが出ないとき（全部のんだ・16:00 に飲んで30分）だけ、器の水を ぺろぺろ飲む
    await openSeeded(page, "/", ALL_CHECKED_SEED, new Date("2026-08-14T16:30:00+09:00"));
    const cat = page.getByTestId("pet-row").getByTestId("icon-cat");
    await expect(cat).toHaveAttribute("data-mood", "drink");
    await expect(cat).toHaveAttribute("data-event", "none");
    await expect.poll(() => runningNames(cat)).toContainEqual(expect.stringContaining("hg-idle"));
  });

  test("ホーム: ＋で飲水すると猫が ごくごく飲み、終わると待機に戻る", async ({ page }) => {
    await openApp(page);
    const cat = page.getByTestId("pet-row").getByTestId("icon-cat");
    await page.getByTestId("quick-water-100").click();
    await expect(cat).toHaveAttribute("data-event", "drink");
    await expect.poll(() => runningNames(cat)).toContainEqual(expect.stringContaining("hg-gulp"));
    // 約2.3秒で もとに戻る（useUiStore の PET_DRINK_MS）
    await expect(cat).toHaveAttribute("data-event", "none", { timeout: 5_000 });
  });

  test("おくすり: 「のんだ！」で器なしの猫のカードが出て カリカリを食べ、消える", async ({ page }) => {
    await openApp(page, undefined, "/?tab=meds");
    await page.getByTestId("drank-btn-朝").click();
    const card = page.getByTestId("med-celebration");
    await expect(card).toBeVisible();
    const cat = card.getByTestId("icon-cat");
    await expect(cat).toHaveAttribute("data-event", "med");
    await expect.poll(() => runningNames(card)).toContainEqual(expect.stringContaining("kb-fall"));
    // 約3.4秒で消える（useUiStore の PET_MED_MS）
    await expect(card).toHaveCount(0, { timeout: 6_000 });
  });

  test("バイタル: 心臓の拍動(heartbeat)が常時動いている", async ({ page }) => {
    await openApp(page, undefined, "/?tab=input");
    await expect
      .poll(() => runningCount(page.getByTestId("heart"), "g"))
      .toBeGreaterThan(0);
  });

  test("バイタル: 高血圧の血管点滅(vein-blink)が動いている", async ({ page }) => {
    await openApp(page, undefined, "/?tab=input");
    await page.getByTestId("vital-bp-sys").fill("150");
    await expect(page.getByTestId("bp-veins")).toBeVisible();
    await expect.poll(() => runningCount(page.getByTestId("bp-veins"))).toBeGreaterThan(0);
  });

  test("バイタル: 低血圧のめまい(dizzy-sway)が動いている", async ({ page }) => {
    await openApp(page, undefined, "/?tab=input");
    await page.getByTestId("vital-bp-sys").fill("85");
    await expect(page.getByTestId("dizzy-marks")).toBeVisible();
    await expect
      .poll(() => runningCount(page.getByTestId("dizzy-marks")))
      .toBeGreaterThan(0);
  });

  test("トースト(toastin)と並べ替え(rowpop)の一過性アニメが発火する", async ({ page }) => {
    // 一過性アニメは終わると getAnimations から消えるため、
    // animationstart イベントの発火記録で検証する
    await page.addInitScript(() => {
      const w = window as unknown as { __animStarts: string[] };
      w.__animStarts = [];
      document.addEventListener(
        "animationstart",
        (e) => {
          const t = e.target as Element | null;
          w.__animStarts.push(t?.getAttribute?.("data-testid") ?? "");
        },
        true
      );
    });
    await openApp(page);

    // toastin: 記録するとトーストがスライドインする
    await page.getByTestId("quick-water-150").click();
    await expect(page.getByTestId("toast")).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(() => (window as unknown as { __animStarts: string[] }).__animStarts)
      )
      .toContain("toast");

    // rowpop: マスタ編集でタイミングを並べ替えると行がポップする
    await page.getByTestId("nav-meds").click();
    await page.getByTestId("toggle-master").click();
    await page.getByTestId("timing-up-昼").click();
    await expect
      .poll(() =>
        page.evaluate(() => (window as unknown as { __animStarts: string[] }).__animStarts)
      )
      .toContain("timing-master-row-昼");
  });
});
