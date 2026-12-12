import { expect, test } from "@playwright/test";
import { openApp } from "./helpers";

test.describe("タブの切り替え（スクロール位置）", () => {
  // 標準の940pxではりれきがほぼ収まってしまうため、低いviewportで確実にスクロールさせる
  test.use({ viewport: { width: 430, height: 480 } });

  test("前のタブで下まで動かしても、切り替えた先のタブは一番上から出る", async ({ page }) => {
    await openApp(page);
    await page.getByTestId("nav-history").click();

    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);

    await page.getByTestId("nav-home").click();
    await expect(page.getByTestId("quick-water-150")).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  });
});
