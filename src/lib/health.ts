/**
 * ヘルスコネクトのバイタルを、みずログの画面で並べて出すための変換（表示だけ。保存しない）。
 * React・Capacitor に依存しない。読み取りは src/native/healthConnect.ts、窓口は src/native/healthClient.ts
 */
import type { RecordDate, VitalRecord } from "@/types/records";
import { formatCalendarDate, toRecordedAt } from "./time";

/** 読む項目。pulse はヘルスコネクトの心拍数 */
export type HealthKind = "temp" | "bp" | "pulse" | "weight";

export const HEALTH_KINDS: readonly HealthKind[] = ["temp", "bp", "pulse", "weight"];

/** 月ごとにまとめて読む項目（件数が少ない）。心拍数は件数が多いので日ごとに読む */
export const MONTH_KINDS: readonly HealthKind[] = ["temp", "bp", "weight"];

/** ネイティブ（またはテスト用の偽物）から受け取る1サンプル */
export interface HealthSampleInput {
  kind: HealthKind;
  /** 体温=℃ / 血圧=上(mmHg) / 心拍数=回/分 / 体重=kg */
  value: number;
  systolic?: number;
  diastolic?: number;
  /** 計った時刻。ISO 8601（ヘルスコネクトは UTC の Z 付きで返す） */
  startDate: string;
  platformId?: string;
  /** 書いたアプリ・機器（パッケージ名など） */
  sourceName?: string;
}

/**
 * ヘルスコネクトの値を、みずログのバイタル記録と同じ形にしたもの。
 * 1サンプル = 1件で、その項目だけ値が入る（血圧は上下）。保存はしない
 */
export type HealthVital = VitalRecord & { fromHealth: true; sourceName?: string };

/** 入力画面の「◯時の記録」・りれきのまとめの項目 */
export type VitalField = "temp" | "bp" | "pulse" | "weight";

/** 項目ごとに「値が入っているか」を見るキー（血圧は上） */
const FIELD_KEY = { temp: "temp", bp: "bpSys", pulse: "pulse", weight: "weight" } as const;

function emptyVital(): Pick<VitalRecord, "temp" | "bpSys" | "bpDia" | "pulse" | "weight"> {
  return { temp: "", bpSys: "", bpDia: "", pulse: "", weight: "" };
}

const isPositive = (n: number | undefined): n is number =>
  typeof n === "number" && Number.isFinite(n) && n > 0;

/** 体重は小数1桁まで（末尾の .0 は付けない）。体温は小数1桁 */
const round1 = (n: number) => Math.round(n * 10) / 10;

/** 1サンプルの値を表示用の文字列にする。読めない値なら null */
function valuesOf(s: HealthSampleInput): Partial<VitalRecord> | null {
  switch (s.kind) {
    case "temp":
      return isPositive(s.value) ? { temp: round1(s.value).toFixed(1) } : null;
    case "weight":
      return isPositive(s.value) ? { weight: String(round1(s.value)) } : null;
    case "pulse":
      return isPositive(s.value) ? { pulse: String(Math.round(s.value)) } : null;
    case "bp": {
      const sys = isPositive(s.systolic) ? s.systolic : s.value;
      if (!isPositive(sys)) return null;
      return {
        bpSys: String(Math.round(sys)),
        bpDia: isPositive(s.diastolic) ? String(Math.round(s.diastolic)) : "",
      };
    }
  }
}

/**
 * サンプル → 表示用の記録。時刻は端末のタイムゾーンの記録日・時刻にする（記録日=暦日）。
 * 心拍数は1時間に1つ（その時間の最後の値）に間引く。時刻順（同じ分は入力順）
 */
export function toHealthVitals(samples: readonly HealthSampleInput[]): HealthVital[] {
  const rows: { ms: number; vital: HealthVital }[] = [];
  for (const s of samples) {
    const ms = Date.parse(s.startDate);
    if (!Number.isFinite(ms)) continue;
    const values = valuesOf(s);
    if (!values) continue;
    const d = new Date(ms);
    const recordDate = formatCalendarDate(d);
    rows.push({
      ms,
      vital: {
        ...emptyVital(),
        ...values,
        // 心拍数は1つの記録に複数のサンプルが入っていて platformId が同じなので、時刻も付けて一意にする
        id: `hc-${s.kind}-${s.platformId ?? "x"}-${ms}`,
        recordedAt: toRecordedAt(recordDate, d.getHours(), d.getMinutes()),
        recordDate,
        fromHealth: true,
        ...(s.sourceName ? { sourceName: s.sourceName } : {}),
      },
    });
  }
  // 時刻順（同時刻は入力順。Array#sort は安定）
  rows.sort((a, b) => a.ms - b.ms);

  // 心拍数: 記録日+時ごとに最後の1つだけ残す
  const lastPulseOfHour = new Map<string, HealthVital>();
  for (const { vital } of rows) {
    if (vital.pulse) lastPulseOfHour.set(vital.recordedAt.slice(0, 13), vital);
  }
  return rows
    .map((r) => r.vital)
    .filter((v) => !v.pulse || lastPulseOfHour.get(v.recordedAt.slice(0, 13)) === v);
}

/** 月の分（体温・血圧・体重）と日の分（心拍数）から、表示日の分だけを時刻順で取り出す */
export function healthVitalsOn(
  monthVitals: readonly HealthVital[],
  dayVitals: readonly HealthVital[],
  date: RecordDate
): HealthVital[] {
  return [...monthVitals, ...dayVitals]
    .filter((v) => v.recordDate === date)
    .sort((a, b) => (a.recordedAt < b.recordedAt ? -1 : a.recordedAt > b.recordedAt ? 1 : 0));
}

/** 'YYYY-MM' の月の 1日 0:00 〜 翌月1日 0:00（端末のタイムゾーン） */
export function monthRange(ym: string): { start: Date; end: Date } {
  const [y, m] = ym.split("-").map(Number);
  return { start: new Date(y, m - 1, 1), end: new Date(y, m, 1) };
}

/** 記録日の 0:00 〜 翌日 0:00（端末のタイムゾーン） */
export function dayRange(date: RecordDate): { start: Date; end: Date } {
  const [y, m, d] = date.split("-").map(Number);
  return { start: new Date(y, m - 1, d), end: new Date(y, m - 1, d + 1) };
}

/** その項目の値が入っている中で一番新しいもの（同じ時刻なら後ろのもの） */
function latestOf<T extends VitalRecord>(list: readonly T[], field: VitalField): T | null {
  const key = FIELD_KEY[field];
  let best: T | null = null;
  for (const v of list) {
    if (v[key] && (!best || v.recordedAt >= best.recordedAt)) best = v;
  }
  return best;
}

/**
 * 入力画面の「◯時の記録」に出す1件。みずログの最新とヘルスコネクトの最新を時刻で比べて新しい方。
 * 同じ時刻（分まで同じ）ならみずログ（本人が入れた値）を出す。どちらにも無ければ null
 */
export function latestWith(
  appVitals: readonly VitalRecord[],
  healthVitals: readonly HealthVital[],
  field: VitalField
): { vital: VitalRecord; fromHealth: boolean } | null {
  const app = latestOf(appVitals, field);
  const health = latestOf(healthVitals, field);
  if (health && (!app || health.recordedAt > app.recordedAt)) {
    return { vital: health, fromHealth: true };
  }
  return app ? { vital: app, fromHealth: false } : null;
}

/** 記録がヘルスコネクトの値か（りれきのまとめで項目の出どころを判定する） */
export function isHealthVital(v: VitalRecord): v is HealthVital {
  return (v as Partial<HealthVital>).fromHealth === true;
}
