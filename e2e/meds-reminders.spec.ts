import { expect, test, type Page } from "@playwright/test";
import { enableAndroidUi, openApp } from "./helpers";

/**
 * 通知設定（Android 版のマスタ編集）。E2E は Web ビルドなので、
 * localStorage の mizu-log.forceAndroidUi=1（dev/E2E 用のフラグ）で Android 専用の画面を出して確かめる。
 * 通知そのものの予約は Android でしか動かないので、ここでは設定の保存・正規化だけを見る
 */

const RD = "2026-08-14";
const ALL = [0, 1, 2, 3, 4, 5, 6];

async function openMaster(page: Page, time?: Date) {
  await openApp(page, time, "/?tab=meds");
  await page.getByTestId("toggle-master").click();
}

/** localStorage に保存された state（persist のエンベロープの中身） */
async function storedState(page: Page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem("mizu-log") ?? "null")?.state);
}

async function storedTiming(page: Page, name: string) {
  const state = await storedState(page);
  return state?.timings.find((t: { name: string }) => t.name === name);
}

function kindChip(page: Page, name: string, kind: "none" | "time" | "after") {
  return page.getByTestId(`timing-reminder-kind-${name}-${kind}`);
}

test.describe("通知設定（Android 専用の画面）", () => {
  test.beforeEach(async ({ page }) => {
    await enableAndroidUi(page);
  });

  test("時刻: 選ぶと 8:00 から始まり、変えた時刻は再読み込みしても残る。なしに戻すと消える", async ({
    page,
  }) => {
    await openMaster(page);
    await expect(kindChip(page, "朝", "none")).toHaveAttribute("data-on", "true");

    await kindChip(page, "朝", "time").click();
    await expect(kindChip(page, "朝", "time")).toHaveAttribute("data-on", "true");
    await expect(page.getByTestId("timing-reminder-hour-朝")).toHaveValue("8");
    await expect(page.getByTestId("timing-reminder-minute-朝")).toHaveValue("0");
    // 分は5分刻み（00〜55 の12個）
    await expect(page.getByTestId("timing-reminder-minute-朝").locator("option")).toHaveCount(12);

    await page.getByTestId("timing-reminder-hour-朝").selectOption("7");
    await page.getByTestId("timing-reminder-minute-朝").selectOption("30");
    await expect
      .poll(() => storedTiming(page, "朝"))
      .toEqual({ name: "朝", weekdays: ALL, reminder: { kind: "time", hour: 7, minute: 30 } });

    await page.reload();
    await page.getByTestId("toggle-master").click();
    await expect(kindChip(page, "朝", "time")).toHaveAttribute("data-on", "true");
    await expect(page.getByTestId("timing-reminder-hour-朝")).toHaveValue("7");
    await expect(page.getByTestId("timing-reminder-minute-朝")).toHaveValue("30");

    // なしに戻すと reminder キーごと消える
    await kindChip(page, "朝", "none").click();
    await expect(page.getByTestId("timing-reminder-hour-朝")).toHaveCount(0);
    await expect.poll(() => storedTiming(page, "朝")).toEqual({ name: "朝", weekdays: ALL });
  });

  test("◯時間後: 一つ上のタイミング＋12時間から始まり、基準に自分は出ない。基準を消すと「なし」に戻る", async ({
    page,
  }) => {
    await openMaster(page);

    await kindChip(page, "晩", "after").click();
    await expect(kindChip(page, "晩", "after")).toHaveAttribute("data-on", "true");
    await expect(page.getByTestId("timing-reminder-base-晩")).toHaveValue("昼");
    await expect(page.getByTestId("timing-reminder-hours-晩")).toHaveValue("12");
    await expect(page.getByTestId("timing-reminder-base-晩").locator("option")).toHaveText([
      "朝",
      "昼",
    ]);

    // 晩 = 朝をのんでから12時間後
    await page.getByTestId("timing-reminder-base-晩").selectOption("朝");
    await expect
      .poll(() => storedTiming(page, "晩"))
      .toEqual({ name: "晩", weekdays: ALL, reminder: { kind: "after", base: "朝", hours: 12 } });

    // 先頭の朝で「◯時間後」を選ぶと、一つ下（昼）が基準になる
    await kindChip(page, "朝", "after").click();
    await expect(page.getByTestId("timing-reminder-base-朝")).toHaveValue("昼");

    // 基準の朝を消すと、晩の通知は「なし」に戻る
    await page.getByTestId("timing-del-朝").click();
    await expect(kindChip(page, "晩", "none")).toHaveAttribute("data-on", "true");
    await expect(page.getByTestId("timing-reminder-base-晩")).toHaveCount(0);
    await expect.poll(() => storedTiming(page, "晩")).toEqual({ name: "晩", weekdays: ALL });
  });

  test("ほかにタイミングが無ければ「◯時間後」は選べない", async ({ page }) => {
    await openMaster(page);
    await page.getByTestId("timing-del-昼").click();
    await page.getByTestId("timing-del-晩").click();
    await expect(kindChip(page, "朝", "after")).toBeDisabled();
    await expect(kindChip(page, "朝", "time")).toBeEnabled();
  });

  test("曜日を変えても、並べ替えても通知設定は残る", async ({ page }) => {
    await openMaster(page);
    await kindChip(page, "朝", "time").click();
    await page.getByTestId("timing-reminder-hour-朝").selectOption("6");

    await page.getByTestId("timing-weekday-朝-0").click(); // 日をオフ
    await page.getByTestId("timing-down-朝").click();

    await expect(kindChip(page, "朝", "time")).toHaveAttribute("data-on", "true");
    await expect(page.getByTestId("timing-reminder-hour-朝")).toHaveValue("6");
    const state = await storedState(page);
    expect(state.timings.map((t: { name: string }) => t.name)).toEqual(["昼", "朝", "晩"]);
    expect(state.timings[1]).toEqual({
      name: "朝",
      weekdays: [1, 2, 3, 4, 5, 6],
      reminder: { kind: "time", hour: 6, minute: 0 },
    });
  });

  test("読み込んだデータの不正な通知設定・基準が無い「◯時間後」は「なし」になる", async ({
    page,
  }) => {
    const seed = {
      state: {
        intakes: [],
        vitals: [],
        flags: [],
        medChecks: {},
        medCheckMinutes: {},
        timings: [
          { name: "朝", weekdays: ALL, reminder: { kind: "time", hour: 99, minute: 0 } },
          { name: "昼", weekdays: ALL, reminder: { kind: "after", base: "無い", hours: 3 } },
          { name: "晩", weekdays: ALL, reminder: { kind: "after", base: "朝", hours: 12 } },
        ],
        medicines: [],
      },
      version: 3,
    };
    await page.addInitScript(
      ([k, v]) => localStorage.setItem(k, v),
      ["mizu-log", JSON.stringify(seed)] as const
    );
    await openMaster(page);

    await expect(kindChip(page, "朝", "none")).toHaveAttribute("data-on", "true");
    await expect(kindChip(page, "昼", "none")).toHaveAttribute("data-on", "true");
    await expect(kindChip(page, "晩", "after")).toHaveAttribute("data-on", "true");
    await expect(page.getByTestId("timing-reminder-base-晩")).toHaveValue("朝");
  });

  test("チェック画面に、おしらせの時刻を出す（◯時間後は基準をチェックすると時刻が決まる）", async ({
    page,
  }) => {
    await openMaster(page);
    await kindChip(page, "朝", "time").click();
    await page.getByTestId("timing-reminder-hour-朝").selectOption("7");
    await page.getByTestId("timing-reminder-minute-朝").selectOption("30");
    await kindChip(page, "晩", "after").click();
    await page.getByTestId("timing-reminder-base-晩").selectOption("朝");

    await page.getByTestId("toggle-master").click();
    await expect(page.getByTestId("timing-reminder-label-朝")).toHaveText("🔔7:30に おしらせ");
    await expect(page.getByTestId("timing-reminder-label-晩")).toHaveText(
      "🔔朝をのんでから12時間後に おしらせ"
    );
    // 通知設定の無い昼には出さない
    await expect(page.getByTestId("timing-reminder-label-昼")).toHaveCount(0);

    // T0=15:00 に朝をチェック → 晩は 15:00 + 12時間 = 翌 3:00
    await page.getByTestId("drank-btn-朝").click();
    await expect(page.getByTestId("timing-reminder-label-晩")).toHaveText(
      "🔔翌 3:00に おしらせ（朝をのんでから12時間後）"
    );
  });

  test("Android の画面では、カメラボタンを出さない", async ({ page }) => {
    await openMaster(page);
    await expect(page.getByTestId("add-medicine")).toBeVisible();
    await expect(page.getByTestId("add-medicine-camera")).toHaveCount(0);
  });
});

test.describe("おしらせの時刻を過ぎたときの2択（「8:00 に のんだ！」「いま のんだ！」）", () => {
  // 朝 = 8:00 におしらせ、昼 = おしらせなし。薬は無くてよい
  const seed = {
    state: {
      intakes: [],
      vitals: [],
      flags: [],
      medChecks: {},
      medCheckMinutes: {},
      timings: [
        { name: "朝", weekdays: ALL, reminder: { kind: "time", hour: 8, minute: 0 } },
        { name: "昼", weekdays: ALL },
      ],
      medicines: [],
    },
    version: 3,
  };

  async function openSeededMeds(page: Page, time: string, android = true) {
    if (android) await enableAndroidUi(page);
    await page.addInitScript(
      ([k, v]) => localStorage.setItem(k, v),
      ["mizu-log", JSON.stringify(seed)] as const
    );
    await openApp(page, new Date(time), "/?tab=meds");
  }

  test("おしらせの時刻を過ぎると2択になり、時刻どおりの方は緑（data-on-time）", async ({ page }) => {
    await openSeededMeds(page, "2026-08-14T13:30:00+09:00");
    await expect(page.getByTestId("drank-due-btn-朝")).toHaveText("8:00 にのんだ！");
    await expect(page.getByTestId("drank-due-btn-朝")).toHaveAttribute("data-on-time", "true");
    await expect(page.getByTestId("drank-btn-朝")).toHaveText("いまのんだ！");
    // おしらせの無い昼は、今までどおり「のんだ！」1つ
    await expect(page.getByTestId("drank-due-btn-昼")).toHaveCount(0);
    await expect(page.getByTestId("drank-btn-昼")).toHaveText("のんだ！");
  });

  test("「8:00 に のんだ！」は 8:00 で記録する", async ({ page }) => {
    await openSeededMeds(page, "2026-08-14T13:30:00+09:00");
    await page.getByTestId("drank-due-btn-朝").click();
    await expect(page.getByTestId("timing-taken-朝")).toHaveText("8時にのんだ");
    await expect.poll(async () => (await storedState(page))?.medChecks).toEqual({ [RD]: { 朝: 8 } });
    await expect
      .poll(async () => (await storedState(page))?.medCheckMinutes)
      .toEqual({ [RD]: { 朝: 0 } });
    // のんだ になったら2択は消える
    await expect(page.getByTestId("drank-due-btn-朝")).toHaveCount(0);
  });

  test("「いま のんだ！」は今の時刻で記録する", async ({ page }) => {
    await openSeededMeds(page, "2026-08-14T13:30:00+09:00");
    await page.getByTestId("drank-btn-朝").click();
    await expect(page.getByTestId("timing-taken-朝")).toHaveText("13時にのんだ");
    await expect.poll(async () => (await storedState(page))?.medChecks).toEqual({ [RD]: { 朝: 13 } });
    await expect
      .poll(async () => (await storedState(page))?.medCheckMinutes)
      .toEqual({ [RD]: { 朝: 30 } });
  });

  test("上の時の欄を今と違う時にすると「いま」ではなく「12時に」と出て、その時で記録する", async ({
    page,
  }) => {
    await openSeededMeds(page, "2026-08-14T13:30:00+09:00");
    await page.getByTestId("sel-hour-prev").click();
    await expect(page.getByTestId("drank-btn-朝")).toHaveText("12時にのんだ！");
    await page.getByTestId("drank-btn-朝").click();
    await expect(page.getByTestId("timing-taken-朝")).toHaveText("12時にのんだ");
  });

  test("おしらせの時刻の前は「のんだ！」1つのまま", async ({ page }) => {
    await openSeededMeds(page, "2026-08-14T07:30:00+09:00");
    await expect(page.getByTestId("drank-due-btn-朝")).toHaveCount(0);
    await expect(page.getByTestId("drank-btn-朝")).toHaveText("のんだ！");
  });

  test("Web の画面（通知が無い）では2択にしない", async ({ page }) => {
    await openSeededMeds(page, "2026-08-14T13:30:00+09:00", false);
    await expect(page.getByTestId("drank-due-btn-朝")).toHaveCount(0);
    await expect(page.getByTestId("drank-btn-朝")).toHaveText("のんだ！");
  });
});

test.describe("チェックした分の保存（「◯時間後」の通知時刻に使う）", () => {
  test("15:23 に「のんだ！」を押すと分 23 が保存され、解除すると消える", async ({ page }) => {
    await openApp(page, new Date("2026-08-14T15:23:00+09:00"), "/?tab=meds");
    await page.getByTestId("drank-btn-朝").click();
    await expect(page.getByTestId("timing-taken-朝")).toHaveText("15時にのんだ");
    await expect.poll(async () => (await storedState(page))?.medChecks).toEqual({ [RD]: { 朝: 15 } });
    await expect
      .poll(async () => (await storedState(page))?.medCheckMinutes)
      .toEqual({ [RD]: { 朝: 23 } });

    await page.getByTestId("timing-check-朝").click();
    await expect(page.getByTestId("drank-btn-朝")).toBeVisible();
    await expect.poll(async () => (await storedState(page))?.medCheckMinutes).toEqual({ [RD]: {} });
  });
});
