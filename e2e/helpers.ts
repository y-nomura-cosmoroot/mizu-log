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

/**
 * 時計を止める（openApp の後に呼ぶ）。ホームの吹き出しは2つあると5秒ごとに入れ替わるので（PetRow）、
 * 吹き出しの中身を確かめるテストは止めてから見る。進めるときは page.clock.runFor
 */
export async function pauseClock(page: Page) {
  // pauseAt は今より前の時刻を渡すと失敗するので、ページの今の時刻の少し先で止める
  const now = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(now + 1_000);
}

/**
 * 時計を止めてから ホームを開き直す（ホームで openApp / openSeeded した後に呼ぶ）。
 * 吹き出しの入れ替えはホームを開いたときから数えるので（PetRow）、止めてから開き直せば かならず最初の「飲み忘れ」から始まる。
 * pauseClock だけだと、開くのに5秒以上かかったとき（並列で重いとき）止める前に入れ替わっていることがある
 */
export async function pauseOnHome(page: Page) {
  await pauseClock(page);
  // ほかのタブを通ってホームに戻ると、猫の段が新しく出る（タブを変えると一番上から表示）
  await page.getByTestId("nav-meds").click();
  await page.getByTestId("nav-home").click();
  await expect(page.getByTestId("pet-row")).toBeVisible();
}

/** ヘルスコネクトの偽物の1サンプル（src/lib/health.ts の HealthSampleInput と同じ形） */
export type FakeHealthSample = {
  kind: "temp" | "bp" | "pulse" | "weight";
  value: number;
  systolic?: number;
  diastolic?: number;
  startDate: string;
};

/** ヘルスコネクトの偽物（src/native/healthClient.ts の FAKE_HEALTH_KEY の中身） */
export type FakeHealth = {
  available?: boolean;
  granted?: FakeHealthSample["kind"][];
  history?: "granted" | "denied" | "unavailable";
  samples?: FakeHealthSample[];
};

/** 'YYYY-MM-DD' の 'HH:mm'（日本時間）に計った1サンプル */
export function hcSample(
  kind: FakeHealthSample["kind"],
  value: number,
  date: string,
  hm: string,
  extra: Partial<FakeHealthSample> = {}
): FakeHealthSample {
  return { kind, value, startDate: `${date}T${hm}:00+09:00`, ...extra };
}

/**
 * T0 の日（8/14）・前の日（8/13）・前の月（7/31）のヘルスコネクトの値。
 * 8/14 の心拍数は 9時に2つ（70 → 80。間引くと 80 だけ）、15:05 にも1つ（シードの 15:00 の記録より新しい）
 */
export const HEALTH_SAMPLES: FakeHealthSample[] = [
  hcSample("weight", 60.8, "2026-08-14", "07:00"),
  hcSample("pulse", 70, "2026-08-14", "09:10"),
  hcSample("temp", 36.9, "2026-08-14", "09:30"),
  hcSample("pulse", 80, "2026-08-14", "09:50"),
  hcSample("bp", 125, "2026-08-14", "11:05", { systolic: 125, diastolic: 80 }),
  hcSample("temp", 37.4, "2026-08-14", "14:20"),
  hcSample("pulse", 68, "2026-08-14", "15:05"),
  hcSample("temp", 37.8, "2026-08-13", "20:15"),
  hcSample("pulse", 74, "2026-08-13", "20:30"),
  hcSample("weight", 61.5, "2026-07-31", "07:15"),
];

/**
 * ヘルスコネクトの偽物を localStorage に入れる（Web ビルドの dev/E2E で、Android の画面を出しているときだけ効く。
 * enableAndroidUi と一緒に使う）。on: true なら、せっていの「ヘルスコネクトの値も見る」もオンにしておく。
 * アプリを開くより前に呼ぶ。addInitScript なので再読み込みのたびにも入れ直す（on: true だとオフにしても戻る）
 */
export async function setFakeHealth(page: Page, fake: FakeHealth, opts: { on?: boolean } = {}) {
  await page.addInitScript(
    ([f, on]) => {
      localStorage.setItem("mizu-log.fakeHealth", f);
      if (on) localStorage.setItem("mizu-log.healthConnect", "1");
    },
    [JSON.stringify(fake), !!opts.on] as const
  );
}
