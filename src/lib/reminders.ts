/**
 * 飲み忘れ通知の予約計画。React・Capacitor に依存しない純粋関数群（Android 版の reminderSync が使う）。
 *
 * 考え方:
 * - 「今の記録から、これから出すべき通知の一覧」を毎回まるごと計算し（planReminders）、
 *   端末に予約済みの一覧との差分だけを取り消し・予約する（diffSchedule）。宣言的に作り直すので、
 *   チェック・解除・マスタ変更・日付の変化のどれが起きても同じ経路で正しくなる
 * - 通知 ID は (記録日, タイミング, 種類) から決まる（reminderId）。同じ通知は何度計算しても同じ ID
 * - 自分の通知かどうかは extra.src で見分ける。ほかの通知（テスト通知を含む）は触らない
 * - hour 0 / minute 0 は正当な値。falsy 判定禁止
 */
import type { MedCheckMinutes, MedChecks, RecordDate, Timing, TimingReminder } from "@/types/records";
import {
  DEFAULT_REMINDER_AFTER_HOURS,
  DEFAULT_REMINDER_TIME,
  REMINDER_HORIZON_DAYS,
  REMINDER_MAX_SCHEDULED,
  REMINDER_OVERDUE_MINUTES,
} from "./constants";
import { hasCheck, isTimingActiveOn } from "./meds";
import { addDays, formatCalendarDate, getRecordDate, pad2 } from "./time";

/** 通知の extra.src。これが付いた通知だけを自分の通知として扱う */
export const REMINDER_SRC = "mizu-log";

/** テスト通知の ID（予約の差分計算では触らない）。0 は使わない */
export const TEST_NOTIFICATION_ID = 1;

/** 通知 ID の範囲（Android の通知 ID は Java の int。0 と 1 は使わない） */
const ID_MIN = 2;
const ID_MAX = 2 ** 31 - 1;

/** due = 飲む時刻のお知らせ / overdue = REMINDER_OVERDUE_MINUTES 分たってもチェックがないときの再通知 */
export type ReminderKind = "due" | "overdue";

export interface PlannedReminder {
  id: number;
  /** 通知を出す時刻（epoch ms） */
  at: number;
  /** 'YYYY-MM-DDTHH:mm'（端末のローカル時刻。表示・テスト用） */
  atLocal: string;
  kind: ReminderKind;
  /** どの記録日の分の通知か（0時を越えても元の記録日のまま） */
  recordDate: RecordDate;
  timing: string;
  title: string;
  body: string;
  /** 通知に付ける extra（そのまま LocalNotifications の extra に渡す） */
  extra: ReminderExtra;
}

/** 通知の extra に入れる情報。予約済み・表示済みの通知を後から読み戻して判定に使う */
export interface ReminderExtra {
  src: typeof REMINDER_SRC;
  /** (記録日, 種類, タイミング) のキー */
  key: string;
  /** 中身の指紋。変わっていたら予約し直す */
  fp: string;
  recordDate: RecordDate;
  timing: string;
  kind: ReminderKind;
}

/** 端末から読み戻した通知（予約済み・表示済み）。中身は extra だけ見る */
export interface NotificationLike {
  id: number;
  extra?: unknown;
}

export interface ReminderPlanInput {
  timings: Timing[];
  medChecks: MedChecks;
  medCheckMinutes: MedCheckMinutes;
  now: Date;
}

/** (記録日, 種類, タイミング) のキー。日付と種類は固定書式なので、名前に "|" が入っても一意 */
export function reminderKey(recordDate: RecordDate, kind: ReminderKind, timing: string): string {
  return `${recordDate}|${kind}|${timing}`;
}

/** キーから通知 ID を決める（FNV-1a 32bit → ID_MIN..ID_MAX）。衝突は planReminders で避ける */
export function reminderId(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return ID_MIN + ((h >>> 0) % (ID_MAX - ID_MIN + 1));
}

function nextId(id: number): number {
  return id >= ID_MAX ? ID_MIN : id + 1;
}

/**
 * キーの並び順に ID を振る。ハッシュが衝突したら次の空き番号へずらす（上限を越えたら ID_MIN へ戻る）。
 * テスト通知の ID は使わない。idOf はテストで衝突を起こすために差し替えられるようにしてある
 */
export function assignIds(keys: string[], idOf: (key: string) => number = reminderId): number[] {
  const used = new Set<number>([TEST_NOTIFICATION_ID]);
  return keys.map((key) => {
    let id = idOf(key);
    while (used.has(id)) id = nextId(id);
    used.add(id);
    return id;
  });
}

/** チェックした分。記録が無い・不正なら 0 分（チェック済みかどうかの正は medChecks） */
export function checkMinuteOf(
  medCheckMinutes: MedCheckMinutes,
  date: RecordDate,
  timing: string
): number {
  const day = medCheckMinutes[date];
  if (!day || !Object.prototype.hasOwnProperty.call(day, timing)) return 0;
  const m = day[timing];
  return Number.isInteger(m) && m >= 0 && m <= 59 ? m : 0;
}

function dateAt(date: RecordDate, hour: number, minute: number): Date {
  const [y, mo, d] = date.split("-").map(Number);
  // hour が 24 以上でも Date が翌日へ繰り上げる（「朝 20:00 ＋12時間」→ 翌 8:00）
  return new Date(y, mo - 1, d, hour, minute);
}

function toLocal(d: Date): string {
  return `${formatCalendarDate(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/**
 * その記録日の飲む時刻（due）。決まらなければ null。
 * - time: その日のその時刻
 * - after: 同じ記録日に base をチェックした時刻（時＋分）＋ hours 時間。base が未チェック・一覧に無いなら null
 */
export function dueAt(
  reminder: TimingReminder,
  date: RecordDate,
  timings: Timing[],
  medChecks: MedChecks,
  medCheckMinutes: MedCheckMinutes
): Date | null {
  if (reminder.kind === "time") return dateAt(date, reminder.hour, reminder.minute);
  if (!timings.some((t) => t.name === reminder.base)) return null;
  const day = medChecks[date] ?? {};
  if (!hasCheck(day, reminder.base)) return null;
  const baseHour = day[reminder.base];
  const baseMinute = checkMinuteOf(medCheckMinutes, date, reminder.base);
  return dateAt(date, baseHour + reminder.hours, baseMinute);
}

/** 通知の本文（どの種類も同じ） */
export const REMINDER_BODY = "のんだら「のんだ！」をおしてください";

/**
 * 通知の文言。タイトルはマスタのタイミング名だけで作る。
 * 薬の名前は入れない（ロック画面や通知欄に出て、まわりの人にも見えるため）
 */
export function reminderText(kind: ReminderKind, timing: string): { title: string; body: string } {
  return {
    title: kind === "due" ? `${timing}のおくすりの時間です` : `${timing}のおくすりがまだです`,
    body: REMINDER_BODY,
  };
}

function fingerprint(p: { key: string; at: number; title: string; body: string }): string {
  return `${p.key}|${p.at}|${p.title}|${p.body}`;
}

/**
 * これから出す通知の一覧（早い順・最大 REMINDER_MAX_SCHEDULED 件）。
 * 対象は「昨日〜(REMINDER_HORIZON_DAYS - 1)日後」の各記録日で、通知設定があり、その日の曜日に飲み、
 * まだチェックしていないタイミング。昨日を含めるのは、0時を越えた「N時間後」と再通知を拾うため。
 * 今より前の時刻は入れない
 */
export function planReminders(input: ReminderPlanInput): PlannedReminder[] {
  const { timings, medChecks, medCheckMinutes, now } = input;
  const nowMs = now.getTime();
  const today = getRecordDate(now);

  type Draft = Omit<PlannedReminder, "id">;
  const drafts: Draft[] = [];
  for (let offset = -1; offset < REMINDER_HORIZON_DAYS; offset++) {
    const date = addDays(today, offset);
    const day = medChecks[date] ?? {};
    for (const t of timings) {
      if (!t.reminder || !isTimingActiveOn(t, date) || hasCheck(day, t.name)) continue;
      const due = dueAt(t.reminder, date, timings, medChecks, medCheckMinutes);
      if (!due) continue;
      const times: Array<[ReminderKind, Date]> = [
        ["due", due],
        ["overdue", new Date(due.getTime() + REMINDER_OVERDUE_MINUTES * 60_000)],
      ];
      for (const [kind, at] of times) {
        if (at.getTime() <= nowMs) continue;
        const key = reminderKey(date, kind, t.name);
        const { title, body } = reminderText(kind, t.name);
        const atMs = at.getTime();
        drafts.push({
          at: atMs,
          atLocal: toLocal(at),
          kind,
          recordDate: date,
          timing: t.name,
          title,
          body,
          extra: {
            src: REMINDER_SRC,
            key,
            fp: fingerprint({ key, at: atMs, title, body }),
            recordDate: date,
            timing: t.name,
            kind,
          },
        });
      }
    }
  }

  drafts.sort((a, b) => a.at - b.at || (a.extra.key < b.extra.key ? -1 : a.extra.key > b.extra.key ? 1 : 0));
  const kept = drafts.slice(0, REMINDER_MAX_SCHEDULED);
  const ids = assignIds(kept.map((d) => d.extra.key));
  return kept.map((d, i) => ({ id: ids[i], ...d }));
}

/** 通知の extra を読む。自分の通知でなければ null（throw しない） */
export function readExtra(extra: unknown): ReminderExtra | null {
  if (typeof extra !== "object" || extra === null) return null;
  const e = extra as Record<string, unknown>;
  if (
    e.src !== REMINDER_SRC ||
    typeof e.key !== "string" ||
    typeof e.fp !== "string" ||
    typeof e.recordDate !== "string" ||
    typeof e.timing !== "string" ||
    (e.kind !== "due" && e.kind !== "overdue")
  ) {
    return null;
  }
  return {
    src: REMINDER_SRC,
    key: e.key,
    fp: e.fp,
    recordDate: e.recordDate,
    timing: e.timing,
    kind: e.kind,
  };
}

/**
 * 予約済みとの差分。cancel = 取り消す ID（計画に無い・中身が変わった）、schedule = 新しく予約するもの。
 * 自分の通知（extra.src）以外とテスト通知は cancel に入れない。
 * 同じ ID が cancel と schedule の両方に入ることがある（中身が変わった）ので、取り消し → 予約の順で行う
 */
export function diffSchedule(
  planned: PlannedReminder[],
  pending: ReadonlyArray<NotificationLike>
): { cancel: number[]; schedule: PlannedReminder[] } {
  const plannedById = new Map(planned.map((p) => [p.id, p]));
  const pendingFp = new Map<number, string>();
  const cancel: number[] = [];
  for (const n of pending) {
    if (n.id === TEST_NOTIFICATION_ID) continue;
    const extra = readExtra(n.extra);
    if (!extra) continue;
    const p = plannedById.get(n.id);
    if (p && p.extra.fp === extra.fp) pendingFp.set(n.id, extra.fp);
    else cancel.push(n.id);
  }
  const schedule = planned.filter((p) => pendingFp.get(p.id) !== p.extra.fp);
  return { cancel, schedule };
}

/**
 * 通知欄から消す通知の ID（表示済みの自分の通知のうち、もう要らないもの）:
 * その記録日にチェック済みになった・タイミングが消えた・通知設定が外れた・昨日より前の記録日の分。
 * 古い分も消すのは、チェックされないまま残った通知がプラグインの保存領域にたまり続けないようにするため
 */
export function deliveredToClear(
  delivered: ReadonlyArray<NotificationLike>,
  timings: Timing[],
  medChecks: MedChecks,
  now: Date
): number[] {
  const oldest = addDays(getRecordDate(now), -1);
  const out: number[] = [];
  for (const n of delivered) {
    if (n.id === TEST_NOTIFICATION_ID) continue;
    const extra = readExtra(n.extra);
    if (!extra) continue;
    const t = timings.find((x) => x.name === extra.timing);
    const checked = hasCheck(medChecks[extra.recordDate] ?? {}, extra.timing);
    if (!t || !t.reminder || checked || extra.recordDate < oldest) out.push(n.id);
  }
  return out;
}

/**
 * おくすりのチェック画面に出す、通知設定の要約。
 * - time: その日の時刻（"8:00"）。note は空
 * - after: 基準をチェック済みなら通知の時刻（0時を越えたら "翌 8:30"）と「朝をのんでから12時間後」。
 *   基準が未チェックなら時刻は null（まだ決まらない）
 */
export function reminderSummary(
  reminder: TimingReminder,
  date: RecordDate,
  timings: Timing[],
  medChecks: MedChecks,
  medCheckMinutes: MedCheckMinutes
): { time: string | null; note: string } {
  const note = reminder.kind === "after" ? `${reminder.base}をのんでから${reminder.hours}時間後` : "";
  const due = dueAt(reminder, date, timings, medChecks, medCheckMinutes);
  if (!due) return { time: null, note };
  const hm = `${due.getHours()}:${pad2(due.getMinutes())}`;
  return { time: formatCalendarDate(due) === date ? hm : `翌 ${hm}`, note };
}

/** 「◯をのんでから N 時間後」の基準に選べるタイミング（自分以外。マスタ順） */
export function afterBaseCandidates(timings: Timing[], name: string): string[] {
  return timings.filter((t) => t.name !== name).map((t) => t.name);
}

/**
 * 通知の種類を切り替えたときの初期値。
 * - time: DEFAULT_REMINDER_TIME（8:00）
 * - after: 一つ上のタイミング（先頭なら一つ下）を基準に DEFAULT_REMINDER_AFTER_HOURS 時間後。
 *   ほかにタイミングが無ければ null（after は選べない）
 */
export function defaultReminder(
  kind: TimingReminder["kind"],
  timings: Timing[],
  name: string
): TimingReminder | null {
  if (kind === "time") {
    return { kind: "time", hour: DEFAULT_REMINDER_TIME.hour, minute: DEFAULT_REMINDER_TIME.minute };
  }
  const i = timings.findIndex((t) => t.name === name);
  const base = i > 0 ? timings[i - 1] : timings.find((t) => t.name !== name);
  return base ? { kind: "after", base: base.name, hours: DEFAULT_REMINDER_AFTER_HOURS } : null;
}
