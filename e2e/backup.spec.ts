import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { enableAndroidUi } from "./helpers";
import { SEED, openSeeded } from "./visual-helpers";

/**
 * きろくのバックアップと復元（せっていタブ。Web 版・Android 版の両方に出る）。
 * Web ビルドではバックアップはダウンロード、復元は <input type="file"> で選ぶ。
 * 復元は全データの置き換え（マージしない）。置き換える前のデータは mizu-log.bak.import に退避する。
 *
 * openSeeded は addInitScript でシードを入れるので、再読み込みするとシードに戻る。ここでは再読み込みしない
 */

type Stored = {
  intakes: { id: string }[];
  timings: { name: string }[];
  medicines: { id: string }[];
};

async function storedState(page: Page, key = "mizu-log"): Promise<Stored | null> {
  return page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? "null")?.state ?? null, key);
}

async function intakeIds(page: Page, key?: string) {
  return (await storedState(page, key))?.intakes.map((r) => r.id).sort() ?? null;
}

const SEED_INTAKE_IDS = SEED.state.intakes.map((r) => r.id).sort();

/** 「きろくをバックアップ」でダウンロードし、保存先のパスを返す */
async function downloadBackup(page: Page) {
  const downloading = page.waitForEvent("download");
  await page.getByTestId("backup-export").click();
  const download = await downloading;
  const path = await download.path();
  return { download, path };
}

/** 「きろくをバックアップから復元」でファイルを選ぶ */
async function chooseFile(
  page: Page,
  file: string | { name: string; mimeType: string; buffer: Buffer }
) {
  const choosing = page.waitForEvent("filechooser");
  await page.getByTestId("backup-import").click();
  await (await choosing).setFiles(file);
}

function textFile(text: string, name = "backup.json") {
  return { name, mimeType: "application/json", buffer: Buffer.from(text, "utf8") };
}

test.describe("きろくのバックアップと復元", () => {
  test("バックアップ: みずログの JSON をダウンロードする", async ({ page }) => {
    await openSeeded(page, "/?tab=settings");
    const downloading = page.waitForEvent("download");
    await page.getByTestId("backup-export").click();
    // トーストは時間で消えるので、ダウンロードの完了（download.path）を待つ前に確かめる
    await expect(page.getByTestId("toast")).toHaveText("バックアップを ダウンロードしました");
    const download = await downloading;

    // 時計は T0(15:00) から実時間で進むので分は決め打ちしない
    expect(download.suggestedFilename()).toMatch(/^mizu-log-20260814-15\d\d\.json$/);

    const file = JSON.parse(await readFile(await download.path(), "utf8"));
    expect(file).toMatchObject({ app: "mizu-log", kind: "export", version: 3 });
    expect(file.exportedAt).toMatch(/^2026-08-14T15:\d\d$/);
    expect(file.state.intakes.map((r: { id: string }) => r.id).sort()).toEqual(SEED_INTAKE_IDS);
    expect(file.state.timings).toEqual(SEED.state.timings);
  });

  test("復元: 確認欄に中身が出て、「復元する」で全データが置き換わる。前のデータは退避される", async ({
    page,
  }) => {
    await openSeeded(page, "/?tab=settings");
    const { path } = await downloadBackup(page);

    // バックアップの後に記録を1件足す（復元すると消えるはず）
    await page.getByTestId("nav-home").click();
    await page.getByTestId("quick-water-50").click();
    await expect.poll(() => intakeIds(page).then((ids) => ids?.length)).toBe(SEED_INTAKE_IDS.length + 1);

    await page.getByTestId("nav-settings").click();
    await chooseFile(page, path);

    const confirm = page.getByTestId("backup-confirm");
    await expect(confirm).toBeVisible();
    await expect(page.getByTestId("backup-exported-at")).toHaveText(/^2026\/8\/14 15:\d\d$/);
    await expect(page.getByTestId("backup-period")).toHaveText("8/13(木)〜8/14(金)（2日分）");
    await expect(confirm).toContainText("5件・2件"); // 飲水量・尿量
    await expect(confirm).toContainText("4つ・3つ"); // のむタイミング・おくすり
    // 確認欄を出しただけでは置き換えない
    expect(await intakeIds(page)).toHaveLength(SEED_INTAKE_IDS.length + 1);

    await page.getByTestId("backup-restore").click();
    await expect(page.getByTestId("toast")).toHaveText("きろくを 復元しました");
    await expect(confirm).toHaveCount(0);
    await expect.poll(() => intakeIds(page)).toEqual(SEED_INTAKE_IDS);
    // 置き換える前のデータ（足した1件を含む）が退避されている
    expect(await intakeIds(page, "mizu-log.bak.import")).toHaveLength(SEED_INTAKE_IDS.length + 1);

    // 画面にも反映される（今日の合計: 150+200+300+120）
    await page.getByTestId("nav-home").click();
    await expect(page.getByTestId("water-day-total")).toHaveText("770ml");
  });

  test("復元: 何もないところに復元しても全データが入る（タイミングとおくすりも）", async ({ page }) => {
    // localStorage はコンテキスト内で共有されるので、別ページではなく
    // シードの中身でバックアップファイルを組み立てて、空のデータに復元する
    await openSeeded(page, "/?tab=settings", null);
    const backup = { app: "mizu-log", kind: "export", exportedAt: "2026-08-14T15:00", ...SEED };
    await chooseFile(page, textFile(JSON.stringify(backup)));
    await expect(page.getByTestId("backup-exported-at")).toHaveText("2026/8/14 15:00");
    await page.getByTestId("backup-restore").click();

    await expect.poll(() => intakeIds(page)).toEqual(SEED_INTAKE_IDS);
    const state = await storedState(page);
    expect(state?.timings.map((t) => t.name)).toEqual(["朝", "昼", "晩", "ねる前"]);
    expect(state?.medicines.map((m) => m.id)).toEqual(["vm1", "vm2", "vm3"]);
  });

  test("やめる: 確認欄を閉じ、データは変わらない", async ({ page }) => {
    await openSeeded(page, "/?tab=settings");
    const { path } = await downloadBackup(page);
    await page.getByTestId("nav-home").click();
    await page.getByTestId("quick-water-50").click();
    await page.getByTestId("nav-settings").click();

    await chooseFile(page, path);
    await expect(page.getByTestId("backup-confirm")).toBeVisible();
    await page.getByTestId("backup-cancel").click();
    await expect(page.getByTestId("backup-confirm")).toHaveCount(0);

    expect(await intakeIds(page)).toHaveLength(SEED_INTAKE_IDS.length + 1);
    expect(await page.evaluate(() => localStorage.getItem("mizu-log.bak.import"))).toBeNull();
  });

  test("読めないファイルは理由を出し、確認欄は出さない。次に選び直すと理由は消える", async ({ page }) => {
    await openSeeded(page, "/?tab=settings");
    const error = page.getByTestId("backup-error");

    const cases: { text: string; reason: string; message: string }[] = [
      { text: "", reason: "empty", message: "ファイルが 空です" },
      { text: "{こわれた", reason: "not-json", message: "みずログの バックアップファイルでは ありません" },
      { text: '{"foo":1}', reason: "not-mizu-log", message: "みずログの バックアップファイルでは ありません" },
      {
        text: '{"app":"mizu-log","kind":"export","version":99,"state":{}}',
        reason: "newer-version",
        message: "新しい版の みずログで バックアップした ファイルです。アプリを 新しくしてください",
      },
      {
        text: '{"app":"mizu-log","kind":"export","version":3}',
        reason: "broken",
        message: "ファイルが こわれていて 読めません",
      },
    ];
    for (const c of cases) {
      await chooseFile(page, textFile(c.text));
      await expect(error).toHaveAttribute("data-reason", c.reason);
      await expect(error).toHaveText(c.message);
      await expect(page.getByTestId("backup-confirm")).toHaveCount(0);
    }
    expect(await intakeIds(page)).toEqual(SEED_INTAKE_IDS);

    // 正しいファイルを選び直すとエラーは消えて確認欄が出る
    const { path } = await downloadBackup(page);
    await chooseFile(page, path);
    await expect(error).toHaveCount(0);
    await expect(page.getByTestId("backup-confirm")).toBeVisible();
  });

  test("確認欄が出たら、ボタンがボトムナビに隠れない位置までスクロールする", async ({ page }) => {
    // 通知パネルも出る Android の画面だと、確認欄が画面の下にはみ出す
    await enableAndroidUi(page);
    await openSeeded(page, "/?tab=settings");
    const { path } = await downloadBackup(page);
    await page.evaluate(() => window.scrollTo(0, 0));

    await chooseFile(page, path);
    await expect(page.getByTestId("backup-confirm")).toBeVisible();
    const gap = () =>
      page.evaluate(() => {
        const button = document.querySelector('[data-testid="backup-restore"]')!;
        const nav = document.querySelector('[data-testid="nav-home"]')!.parentElement!;
        return nav.getBoundingClientRect().top - button.getBoundingClientRect().bottom;
      });
    await expect.poll(gap).toBeGreaterThanOrEqual(0);
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  });
});
