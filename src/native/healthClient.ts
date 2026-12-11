/**
 * 画面（コンポーネント）からヘルスコネクトを使う窓口。Capacitor を静的に import しない。
 *
 * - Android ビルド → healthConnect.ts（プラグイン）を動的 import して読む
 * - Web ビルドで dev/E2E のフラグ（showAndroidUi）のとき → localStorage `mizu-log.fakeHealth` の偽物を読む
 *   （表示の作りを dev サーバーと E2E で確かめるため。本番の Web ビルドでは効かない）
 * - それ以外の Web ビルドでは何もしない
 *
 * 状態と読んだ値は useUiStore.health に書く（非永続）。オン/オフだけ localStorage `mizu-log.healthConnect` に残す
 * （許可は端末ごとなので、バックアップ・復元には含めない）。読み取りに失敗しても記録の操作は止めない
 */
import { ymKey } from "@/lib/calendar";
import {
  dayRange,
  HEALTH_KINDS,
  monthRange,
  MONTH_KINDS,
  toHealthVitals,
  type HealthKind,
  type HealthSampleInput,
} from "@/lib/health";
import { useUiStore, type HealthCache, type HealthState } from "@/stores/useUiStore";
import type { RecordDate } from "@/types/records";
import { IS_ANDROID_BUILD, showAndroidUi } from "./buildTarget";

const ENABLED_KEY = "mizu-log.healthConnect";

/**
 * dev/E2E 用の偽物（JSON）: `{ available?, granted?, history?, samples? }`。
 * キーが無い・available が false なら「この端末では使えません」。granted の既定は4項目全部、history の既定は granted。
 * samples は HealthSampleInput（startDate は `+09:00` 付きなどの ISO）
 */
export const FAKE_HEALTH_KEY = "mizu-log.fakeHealth";

/** 同じ月・同じ日をこの時間内に読んでいれば読み直さない */
const STALE_MS = 60_000;

type Access = {
  available: boolean;
  granted: HealthKind[];
  history: "granted" | "denied" | "unavailable";
};

interface Backend {
  checkAccess(): Promise<Access>;
  requestAccess(): Promise<Access>;
  readRange(kinds: readonly HealthKind[], start: Date, end: Date): Promise<HealthSampleInput[]>;
  openSettings(): Promise<void>;
}

type FakeHealth = {
  available?: boolean;
  granted?: HealthKind[];
  history?: Access["history"];
  samples?: HealthSampleInput[];
};

function readFake(): FakeHealth | null {
  try {
    const raw = window.localStorage.getItem(FAKE_HEALTH_KEY);
    return raw ? (JSON.parse(raw) as FakeHealth) : null;
  } catch {
    return null;
  }
}

function fakeAccess(): Access {
  const f = readFake();
  if (!f || f.available === false) return { available: false, granted: [], history: "unavailable" };
  return {
    available: true,
    granted: f.granted ?? [...HEALTH_KINDS],
    history: f.history ?? "granted",
  };
}

const fakeBackend: Backend = {
  checkAccess: async () => fakeAccess(),
  requestAccess: async () => fakeAccess(),
  readRange: async (kinds, start, end) =>
    (readFake()?.samples ?? []).filter((s) => {
      const ms = Date.parse(s.startDate);
      return kinds.includes(s.kind) && ms >= start.getTime() && ms < end.getTime();
    }),
  openSettings: async () => {},
};

async function backend(): Promise<Backend | null> {
  if (IS_ANDROID_BUILD) return import("./healthConnect");
  if (showAndroidUi()) return fakeBackend;
  return null;
}

const ui = () => useUiStore.getState();
const setHealth = (patch: Partial<HealthState>) => ui().setHealth(patch);

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** せっていの「ヘルスコネクトの値も見る」がオンか（Android 専用の画面を出さないときは常にオフ） */
export function loadHealthEnabled(): boolean {
  if (!showAndroidUi()) return false;
  try {
    return window.localStorage.getItem(ENABLED_KEY) === "1";
  } catch {
    return false;
  }
}

function saveHealthEnabled(on: boolean): void {
  try {
    if (on) window.localStorage.setItem(ENABLED_KEY, "1");
    else window.localStorage.removeItem(ENABLED_KEY);
  } catch {
    // 保存できなくても今回の表示はできる
  }
}

function accessPatch(a: Access): Partial<HealthState> {
  return {
    status: !a.available ? "unavailable" : a.granted.length === 0 ? "denied" : "ok",
    granted: a.granted,
    history: a.history,
  };
}

/** 起動時（AppShell）: オンなら許可を確かめる */
export async function startHealth(): Promise<void> {
  if (!loadHealthEnabled()) return;
  setHealth({ enabled: true, status: "checking" });
  await recheckHealth();
}

/**
 * 許可を確かめ直す（起動時・アプリが前面に戻ったとき）。画面は出さない。
 * ヘルスコネクトの設定で許可を取り消されていることがある
 */
export async function recheckHealth(): Promise<void> {
  if (!ui().health.enabled) return;
  try {
    const b = await backend();
    if (!b) return;
    setHealth(accessPatch(await b.checkAccess()));
  } catch (e) {
    setHealth({ status: "error", lastError: errorText(e) });
  }
}

/** アプリが前面に戻ったとき: 読み直させて、許可を確かめ直す */
export async function resumeHealth(): Promise<void> {
  if (!ui().health.enabled) return;
  ui().invalidateHealth();
  await recheckHealth();
}

/** せっていでオンにしたとき: 許可を求める。1つも許可されなければオフに戻す（理由は status に残る） */
export async function enableHealth(): Promise<void> {
  try {
    const b = await backend();
    if (!b) return;
    setHealth({ status: "checking", lastError: null });
    const patch = accessPatch(await b.requestAccess());
    const ok = patch.status === "ok";
    saveHealthEnabled(ok);
    setHealth({ ...patch, enabled: ok });
  } catch (e) {
    saveHealthEnabled(false);
    setHealth({ enabled: false, status: "error", lastError: errorText(e) });
  }
}

/** せっていでオフにしたとき */
export function disableHealth(): void {
  saveHealthEnabled(false);
  ui().resetHealth();
}

/** ヘルスコネクトの設定画面を開く（許可の変更・入っていなければ入れる） */
export async function openHealthSettings(): Promise<void> {
  try {
    await (await backend())?.openSettings();
  } catch {
    // 開けなくても何もしない
  }
}

const isFresh = (c: HealthCache | undefined, now: number) => !!c && now - c.at < STALE_MS;

/** 同じ範囲の読み取りは同時に1つだけ */
const inflight = new Set<string>();

async function load(
  scope: "month" | "day",
  key: string,
  kinds: readonly HealthKind[],
  range: { start: Date; end: Date }
): Promise<void> {
  const id = `${scope}:${key}`;
  if (inflight.has(id)) return;
  inflight.add(id);
  try {
    const b = await backend();
    if (!b) return;
    const samples = kinds.length > 0 ? await b.readRange(kinds, range.start, range.end) : [];
    ui().putHealthCache(scope, key, toHealthVitals(samples), Date.now());
    setHealth({ lastError: null });
  } catch (e) {
    setHealth({ lastError: errorText(e) });
  } finally {
    inflight.delete(id);
  }
}

/**
 * 表示日の分を読む（まだ読んでいない・60秒より古ければ）。
 * 体温・血圧・体重はその月をまとめて、心拍数はその日だけ読む。オフ・許可なしなら何もしない
 */
export function ensureHealthLoaded(date: RecordDate): void {
  const { health } = ui();
  if (!health.enabled || health.status !== "ok") return;
  const now = Date.now();
  const ym = ymKey(date);
  if (!isFresh(health.byMonth[ym], now)) {
    const kinds = MONTH_KINDS.filter((k) => health.granted.includes(k));
    void load("month", ym, kinds, monthRange(ym));
  }
  if (health.granted.includes("pulse") && !isFresh(health.heartByDate[date], now)) {
    void load("day", date, ["pulse"], dayRange(date));
  }
}
