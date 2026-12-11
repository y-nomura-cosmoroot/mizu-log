/**
 * きろくのバックアップと復元（「せってい」タブ。Web 版・Android 版の両方）。React に依存しない純粋関数群。
 *
 * - バックアップ: {app, kind, exportedAt, version, state} の JSON ファイル。state は AppData（store の関数は含めない）
 * - 復元: 別アプリ・壊れた JSON は理由つきで失敗。中身は migrate.ts の正規化に通す（throw しない）
 *   - version 1|2: migratePersisted（暦日への移行を含む）
 *   - version 3（= PERSIST_VERSION）: normalizeAppData（型不正なレコードは除く）
 *   - それより新しい: このアプリでは読めない（アプリを新しくしてもらう）
 *   - 復元は全部の置き換え（useAppStore.replaceAll）。足し合わせはしない
 * 自動・定期のバックアップやクラウドへの保存は作らない（ファイルの書き出し・読み込みだけ）
 */
import type { AppData, RecordDate } from "@/types/records";
import {
  PERSIST_VERSION,
  migratePersisted,
  normalizeAppData,
  pickAppData,
} from "./migrate";
import { formatCalendarDate, pad2 } from "./time";

export const EXPORT_APP = "mizu-log";
export const EXPORT_KIND = "export";

const RECORD_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 確認シートに出す中身の要約 */
export interface TransferSummary {
  /** 記録がある最初・最後の記録日（記録が無ければ null） */
  firstDate: RecordDate | null;
  lastDate: RecordDate | null;
  /** 記録がある日数 */
  dayCount: number;
  water: number;
  urine: number;
  vitals: number;
  stool: number;
  meal: number;
  /** 内服チェックの件数 */
  medChecks: number;
  timings: number;
  medicines: number;
}

export type TransferFailure =
  | "empty" // 空のファイル
  | "not-json" // JSON として読めない
  | "not-mizu-log" // みずログの書き出しファイルではない
  | "newer-version" // 新しい版のアプリで書き出された
  | "broken"; // みずログのファイルだが中身が壊れている

export type ParseResult =
  | { ok: true; data: AppData; summary: TransferSummary; exportedAt: string }
  | { ok: false; reason: TransferFailure };

/** 書き出すファイルの中身（JSON 文字列） */
export function buildExport(data: AppData, now: Date): string {
  return JSON.stringify({
    app: EXPORT_APP,
    kind: EXPORT_KIND,
    exportedAt: `${formatCalendarDate(now)}T${pad2(now.getHours())}:${pad2(now.getMinutes())}`,
    version: PERSIST_VERSION,
    state: pickAppData(data),
  });
}

/** 復元の確認欄に出すバックアップの日時（"2026-12-11T09:05" → "2026/12/11 9:05"）。形が違えば "" */
export function formatExportedAt(exportedAt: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(exportedAt);
  if (!m) return "";
  return `${m[1]}/${Number(m[2])}/${Number(m[3])} ${Number(m[4])}:${m[5]}`;
}

/** 書き出すファイル名（mizu-log-YYYYMMDD-HHmm.json） */
export function exportFileName(now: Date): string {
  const ymd = formatCalendarDate(now).replace(/-/g, "");
  return `mizu-log-${ymd}-${pad2(now.getHours())}${pad2(now.getMinutes())}.json`;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** 読み込んだファイルの中身を AppData にする。throw しない */
export function parseExport(text: string): ParseResult {
  if (text.trim() === "") return { ok: false, reason: "empty" };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, reason: "not-json" };
  }
  if (!isPlainObject(raw) || raw.app !== EXPORT_APP || raw.kind !== EXPORT_KIND) {
    return { ok: false, reason: "not-mizu-log" };
  }
  const version = raw.version;
  if (!Number.isInteger(version) || (version as number) < 1 || !isPlainObject(raw.state)) {
    return { ok: false, reason: "broken" };
  }
  if ((version as number) > PERSIST_VERSION) return { ok: false, reason: "newer-version" };
  try {
    const data =
      version === PERSIST_VERSION
        ? normalizeAppData(raw.state)
        : migratePersisted(raw.state, version as number);
    return {
      ok: true,
      data,
      summary: summarize(data),
      exportedAt: typeof raw.exportedAt === "string" ? raw.exportedAt : "",
    };
  } catch {
    return { ok: false, reason: "broken" };
  }
}

/** 中身の要約（確認シート用） */
export function summarize(data: AppData): TransferSummary {
  const dates = new Set<RecordDate>();
  const addDate = (d: string) => {
    if (RECORD_DATE_RE.test(d)) dates.add(d);
  };
  for (const r of data.intakes) addDate(r.recordDate);
  for (const r of data.vitals) addDate(r.recordDate);
  for (const r of data.flags) addDate(r.recordDate);
  let medChecks = 0;
  for (const [date, day] of Object.entries(data.medChecks)) {
    const n = Object.keys(day).length;
    if (n > 0) addDate(date);
    medChecks += n;
  }
  const sorted = [...dates].sort();
  return {
    firstDate: sorted[0] ?? null,
    lastDate: sorted[sorted.length - 1] ?? null,
    dayCount: sorted.length,
    water: data.intakes.filter((r) => r.kind === "water").length,
    urine: data.intakes.filter((r) => r.kind === "urine").length,
    vitals: data.vitals.length,
    stool: data.flags.filter((r) => r.kind === "stool").length,
    meal: data.flags.filter((r) => r.kind === "meal").length,
    medChecks,
    timings: data.timings.length,
    medicines: data.medicines.length,
  };
}

/**
 * 置き換えると消えてしまうデータがあるか（復元前の確認用）。
 * 記録・内服チェック・薬のどれかがあれば true。タイミングは初期値でも存在するので見ない
 */
export function hasAnyData(data: AppData): boolean {
  return (
    data.intakes.length > 0 ||
    data.vitals.length > 0 ||
    data.flags.length > 0 ||
    data.medicines.length > 0 ||
    Object.values(data.medChecks).some((day) => Object.keys(day).length > 0)
  );
}
