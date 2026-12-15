/**
 * 通知（飲み忘れ・水分のおしらせ）の予約計画。React・Capacitor に依存しない純粋関数群（Android 版の reminderSync が使う）。
 *
 * 考え方:
 * - 「今の記録から、これから出すべき通知の一覧」を毎回まるごと計算し（planReminders）、
 *   端末に予約済みの一覧との差分だけを取り消し・予約する（diffSchedule）。宣言的に作り直すので、
 *   チェック・解除・マスタ変更・飲水の記録・日付の変化のどれが起きても同じ経路で正しくなる
 * - 通知 ID は予約のキーから決まる（reminderId）。同じ通知は何度計算しても同じ ID。
 *   おくすりは (記録日, 種類, タイミング)、水分は最後に水を飲んだ記録の時刻がキー
 * - 自分の通知かどうかは extra.src で見分ける。ほかの通知（テスト通知を含む）は触らない
 * - hour 0 / minute 0 は正当な値。falsy 判定禁止
 */
import type {
  IntakeRecord,
  MedCheckMinutes,
  MedChecks,
  RecordDate,
  Timing,
  TimingReminder,
} from "@/types/records";
import {
  DEFAULT_REMINDER_AFTER_HOURS,
  DEFAULT_REMINDER_TIME,
  REMINDER_HORIZON_DAYS,
  REMINDER_MAX_SCHEDULED,
  REMINDER_OVERDUE_MINUTES,
  WATER_ACTION_AMOUNTS,
  WATER_QUIET_END_HOUR,
  WATER_QUIET_START_HOUR,
  WATER_REMINDER_MINUTES,
} from "./constants";
import { ADVICE_MESSAGES } from "./intakeAdvice";
import { hasCheck, isTimingActiveOn } from "./meds";
import { addDays, formatCalendarDate, getRecordDate, pad2, parseRecordedAt } from "./time";

/** 通知の extra.src。これが付いた通知だけを自分の通知として扱う */
export const REMINDER_SRC = "mizu-log";

/** テスト通知の ID（予約の差分計算では触らない）。0 は使わない */
export const TEST_NOTIFICATION_ID = 1;

/** 通知 ID の範囲（Android の通知 ID は Java の int。0 と 1 は使わない） */
const ID_MIN = 2;
const ID_MAX = 2 ** 31 - 1;

/**
 * due = 飲む時刻のお知らせ / overdue = REMINDER_OVERDUE_MINUTES 分たってもチェックがないときの再通知 /
 * water = 最後に水を飲んでから WATER_REMINDER_MINUTES 分たったときの水分のおしらせ
 */
export type ReminderKind = "due" | "overdue" | "water";

/** おくすりの通知の種類 */
export type MedReminderKind = Exclude<ReminderKind, "water">;

/** 水分の通知のボタンの組の ID（registerActionTypes で登録し、通知の actionTypeId で付ける） */
export const WATER_ACTION_TYPE = "mizu-log-water";

/**
 * おくすりの通知のボタンの組の ID。ボタンの文字に飲む時刻（「8:00 に のんだ」）を入れるため、時刻ごとに組を分ける
 * （ボタンの文字は通知ごとには渡せず、登録した組から出る）。プラグインは組ごとに保存ファイルを作って消さないが、
 * 増えるのは使った時刻の数だけ
 */
export function medActionTypeId(hour: number, minute: number): string {
  return `mizu-log-med-${pad2(hour)}${pad2(minute)}`;
}

/** おくすりの通知の「8:00 に のんだ」（飲む時刻で記録）と「いま のんだ」（今の時刻で記録）のボタンの ID */
export const MED_TOOK_DUE_ACTION = "took-due";
export const MED_TOOK_NOW_ACTION = "took-now";

/** 水分の通知の「+◯ml」ボタンの ID */
export function waterActionId(ml: number): string {
  return `water-${ml}`;
}

/** 通知のボタンの組（registerActionTypes に渡す形） */
export interface ReminderActionType {
  id: string;
  actions: Array<{ id: string; title: string }>;
}

/** おくすりの通知のボタンの組（飲む時刻ごと） */
function medActionType(hour: number, minute: number): ReminderActionType {
  return {
    id: medActionTypeId(hour, minute),
    actions: [
      { id: MED_TOOK_DUE_ACTION, title: `${hour}:${pad2(minute)} に のんだ` },
      { id: MED_TOOK_NOW_ACTION, title: "いま のんだ" },
    ],
  };
}

/**
 * registerActionTypes に渡すボタンの組: 水分の組と、渡した通知（おくすり）の飲む時刻ごとの組。
 * 予約する前に登録する（組は通知を出すときに読まれる）
 */
export function reminderActionTypes(
  planned: ReadonlyArray<Pick<PlannedReminder, "extra">>
): ReminderActionType[] {
  const out = new Map<string, ReminderActionType>([
    [
      WATER_ACTION_TYPE,
      {
        id: WATER_ACTION_TYPE,
        actions: WATER_ACTION_AMOUNTS.map((ml) => ({ id: waterActionId(ml), title: `+${ml}ml` })),
      },
    ],
  ]);
  for (const { extra } of planned) {
    if (extra.dueHour == null || extra.dueMinute == null) continue;
    const t = medActionType(extra.dueHour, extra.dueMinute);
    if (!out.has(t.id)) out.set(t.id, t);
  }
  return [...out.values()];
}

export interface PlannedReminder {
  id: number;
  /** 通知を出す時刻（epoch ms） */
  at: number;
  /** 'YYYY-MM-DDTHH:mm'（端末のローカル時刻。表示・テスト用） */
  atLocal: string;
  kind: ReminderKind;
  /** どの記録日の分の通知か（0時を越えても元の記録日のまま）。水分は出す日 */
  recordDate: RecordDate;
  /** おくすりのタイミング名。水分は "" */
  timing: string;
  title: string;
  body: string;
  /** 通知に付けるボタンの組（おくすりは medActionTypeId、水分は WATER_ACTION_TYPE） */
  actionTypeId: string;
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
  /**
   * おくすりの飲む時刻（再通知でも元の時刻）。「8:00 に のんだ」で記録する時・分。水分には無い。
   * 0時を越えた「N時間後」は翌日の時刻（記録日のまま、その時・分で記録する。アプリで記録日を開いて押したのと同じ）
   */
  dueHour?: number;
  dueMinute?: number;
}

/** 端末から読み戻した通知（予約済み・表示済み）。中身は extra だけ見る */
export interface NotificationLike {
  id: number;
  extra?: unknown;
}

/** 水分のおしらせの入力。enabled はせっていのスイッチ（端末ごと） */
export interface WaterReminderInput {
  enabled: boolean;
  intakes: IntakeRecord[];
}

export interface ReminderPlanInput {
  timings: Timing[];
  medChecks: MedChecks;
  medCheckMinutes: MedCheckMinutes;
  now: Date;
  /** 無ければ水分のおしらせは出さない */
  water?: WaterReminderInput;
}

/** (記録日, 種類, タイミング) のキー。日付と種類は固定書式なので、名前に "|" が入っても一意 */
export function reminderKey(recordDate: RecordDate, kind: MedReminderKind, timing: string): string {
  return `${recordDate}|${kind}|${timing}`;
}

/** FNV-1a 32bit（符号なし） */
function hash32(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** キーから通知 ID を決める（FNV-1a 32bit → ID_MIN..ID_MAX）。衝突は planReminders で避ける */
export function reminderId(key: string): number {
  return ID_MIN + (hash32(key) % (ID_MAX - ID_MIN + 1));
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

/**
 * おくすりのチェック行（Android 版）の「8:00 に のんだ！」ボタンで記録する時刻。通知の「8:00 に のんだ」と同じく、飲む時刻（due）で記録する。
 * 出さないときは null:
 * - 飲む時刻が決まらない（after の基準が未チェックなど）
 * - 飲む時刻がまだ来ていない
 * - 飲む時刻の「時」が、「のんだ！」で記録する時（selHour）と同じ（どちらを押しても同じ「◯時にのんだ」になるため）
 */
export function dueCheckTime(
  reminder: TimingReminder,
  date: RecordDate,
  timings: Timing[],
  medChecks: MedChecks,
  medCheckMinutes: MedCheckMinutes,
  selHour: number,
  now: Date
): { hour: number; minute: number } | null {
  const due = dueAt(reminder, date, timings, medChecks, medCheckMinutes);
  if (!due || due.getTime() > now.getTime()) return null;
  const hour = due.getHours();
  if (hour === selHour) return null;
  return { hour, minute: due.getMinutes() };
}

/**
 * その記録日に「飲む時刻から REMINDER_OVERDUE_MINUTES 分たっても のんだ がない」タイミング名（マスタ順）。
 * 再通知（overdue）と同じ基準。ホームの猫が ぐったりするかに使う。数えないもの:
 * - おしらせを設定していない（飲む時刻が分からない）
 * - その日の曜日に飲まない・チェック済み
 * - 飲む時刻が決まらない（after の基準が未チェックなど）・まだ時刻から30分たっていない
 */
export function overdueTimings(
  timings: Timing[],
  medChecks: MedChecks,
  medCheckMinutes: MedCheckMinutes,
  date: RecordDate,
  now: Date
): string[] {
  const day = medChecks[date] ?? {};
  const nowMs = now.getTime();
  return timings
    .filter((t) => {
      if (!t.reminder || !isTimingActiveOn(t, date) || hasCheck(day, t.name)) return false;
      const due = dueAt(t.reminder, date, timings, medChecks, medCheckMinutes);
      return due != null && nowMs >= due.getTime() + REMINDER_OVERDUE_MINUTES * 60_000;
    })
    .map((t) => t.name);
}

/** おくすりの時間の通知（due）の本文（ボタンは「8:00 に のんだ」「いま のんだ」） */
export const REMINDER_BODY = "のんだら ボタンを おしてください";

/** おくすりの再通知（overdue）の本文 */
export const REMINDER_OVERDUE_BODY = "おくすりは忘れずにのみましょう";

/**
 * おくすりの通知の文言。タイトルはマスタのタイミング名だけで作る。
 * 薬の名前は入れない（ロック画面や通知欄に出て、まわりの人にも見えるため）
 */
export function reminderText(kind: MedReminderKind, timing: string): { title: string; body: string } {
  return kind === "due"
    ? { title: `${timing}のおくすりの時間です`, body: REMINDER_BODY }
    : { title: `${timing}のおくすりがまだです`, body: REMINDER_OVERDUE_BODY };
}

/** 水分のおしらせの本文 */
export const WATER_REMINDER_BODY = "のんだら 飲水量に 記録しましょう";

/**
 * 水分のおしらせの文言。タイトルはホームの吹き出しの「促す」文言から1つ（改行は除く）。
 * 予約のキーから決めるので、同期し直しても同じ文言のまま（変わると予約し直しになる）
 */
export function waterReminderText(key: string): { title: string; body: string } {
  const list = ADVICE_MESSAGES.urge;
  return { title: list[hash32(key) % list.length].replace(/\n/g, ""), body: WATER_REMINDER_BODY };
}

/** 水分のおしらせを出さない時間帯か（22:00〜6:59） */
export function isWaterQuietHour(hour: number): boolean {
  return hour >= WATER_QUIET_START_HOUR || hour < WATER_QUIET_END_HOUR;
}

/**
 * いちばん新しい水の記録の時刻（尿は数えない）。記録が無い・解釈できないものしか無ければ null。
 * 時刻が同じ記録が複数あっても同じ値になる
 */
function latestWater(intakes: IntakeRecord[]): Date | null {
  let latest: Date | null = null;
  for (const x of intakes) {
    if (x.kind !== "water") continue;
    const d = parseRecordedAt(x.recordedAt);
    if (!Number.isFinite(d.getTime())) continue;
    if (!latest || d.getTime() > latest.getTime()) latest = d;
  }
  return latest;
}

function waterKeyOf(last: Date): string {
  return `water|${toLocal(last)}`;
}

/** 水分のおしらせのキー（いま基準にしている最後の飲水）。オフ・記録なしは null */
export function waterReminderKey(water: WaterReminderInput | undefined): string | null {
  if (!water || !water.enabled) return null;
  const last = latestWater(water.intakes);
  return last ? waterKeyOf(last) : null;
}

/**
 * 予約した通知の中身の指紋。ボタンの組も入れるのは、ボタンの組が変わる前に予約した通知（指紋が違う）を
 * 次の同期で予約し直して、今のボタンにするため
 */
function fingerprint(p: {
  key: string;
  at: number;
  title: string;
  body: string;
  actionTypeId: string;
}): string {
  return `${p.key}|${p.at}|${p.title}|${p.body}|${p.actionTypeId}`;
}

type Draft = Omit<PlannedReminder, "id">;

/**
 * 水分のおしらせ（0件か1件）。最後に水を飲んだ記録から WATER_REMINDER_MINUTES 分後で、
 * 今より後、かつ夜（22:00〜6:59）でなければ出す。夜に当たる分は朝にも回さない。
 * 1日の目標に達していても出す（ホームの吹き出しと同じ）
 */
function planWaterReminder(water: WaterReminderInput | undefined, now: Date): Draft | null {
  if (!water || !water.enabled) return null;
  const last = latestWater(water.intakes);
  if (!last) return null;
  const key = waterKeyOf(last);
  const at = new Date(last.getTime() + WATER_REMINDER_MINUTES * 60_000);
  if (at.getTime() <= now.getTime() || isWaterQuietHour(at.getHours())) return null;
  const { title, body } = waterReminderText(key);
  const recordDate = getRecordDate(at);
  return {
    at: at.getTime(),
    atLocal: toLocal(at),
    kind: "water",
    recordDate,
    timing: "",
    title,
    body,
    actionTypeId: WATER_ACTION_TYPE,
    extra: {
      src: REMINDER_SRC,
      key,
      fp: fingerprint({ key, at: at.getTime(), title, body, actionTypeId: WATER_ACTION_TYPE }),
      recordDate,
      timing: "",
      kind: "water",
    },
  };
}

/**
 * これから出す通知の一覧（早い順・最大 REMINDER_MAX_SCHEDULED 件）。
 * おくすりの対象は「昨日〜(REMINDER_HORIZON_DAYS - 1)日後」の各記録日で、通知設定があり、その日の曜日に飲み、
 * まだチェックしていないタイミング。昨日を含めるのは、0時を越えた「N時間後」と再通知を拾うため。
 * 水分のおしらせ（planWaterReminder）も同じ一覧に入れて、ID が重ならないように振る。
 * 今より前の時刻は入れない
 */
export function planReminders(input: ReminderPlanInput): PlannedReminder[] {
  const { timings, medChecks, medCheckMinutes, now } = input;
  const nowMs = now.getTime();
  const today = getRecordDate(now);

  const drafts: Draft[] = [];
  for (let offset = -1; offset < REMINDER_HORIZON_DAYS; offset++) {
    const date = addDays(today, offset);
    const day = medChecks[date] ?? {};
    for (const t of timings) {
      if (!t.reminder || !isTimingActiveOn(t, date) || hasCheck(day, t.name)) continue;
      const due = dueAt(t.reminder, date, timings, medChecks, medCheckMinutes);
      if (!due) continue;
      const times: Array<[MedReminderKind, Date]> = [
        ["due", due],
        ["overdue", new Date(due.getTime() + REMINDER_OVERDUE_MINUTES * 60_000)],
      ];
      const dueHour = due.getHours();
      const dueMinute = due.getMinutes();
      const actionTypeId = medActionTypeId(dueHour, dueMinute);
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
          actionTypeId,
          extra: {
            src: REMINDER_SRC,
            key,
            fp: fingerprint({ key, at: atMs, title, body, actionTypeId }),
            recordDate: date,
            timing: t.name,
            kind,
            dueHour,
            dueMinute,
          },
        });
      }
    }
  }
  const water = planWaterReminder(input.water, now);
  if (water) drafts.push(water);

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
    (e.kind !== "due" && e.kind !== "overdue" && e.kind !== "water")
  ) {
    return null;
  }
  const out: ReminderExtra = {
    src: REMINDER_SRC,
    key: e.key,
    fp: e.fp,
    recordDate: e.recordDate,
    timing: e.timing,
    kind: e.kind,
  };
  // 飲む時刻は「8:00 に のんだ」にだけ使う。無い・不正でも通知としては読む（予約の差分・通知欄の掃除は続ける）
  if (isClock(e.dueHour, 23) && isClock(e.dueMinute, 59)) {
    out.dueHour = e.dueHour;
    out.dueMinute = e.dueMinute;
  }
  return out;
}

function isClock(v: unknown, max: number): v is number {
  return Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max;
}

/** 「のんだ」をどの時刻で記録するか。now = 今の時刻（アプリの「のんだ！」と同じ） */
export type MedCheckTime = { hour: number; minute: number } | "now";

/** 通知を押したときにやること（resolveTap） */
export type TapAction =
  | { type: "check-med"; date: RecordDate; timing: string; time: MedCheckTime }
  | { type: "add-water"; ml: number }
  | { type: "open-home" }
  | { type: "open-meds"; date: RecordDate };

/**
 * 押された通知とボタンから、やることを1つ決める。actionId はプラグインの localNotificationActionPerformed の値
 * （通知そのものを押したときは "tap"）。
 * - おくすりの通知の「8:00 に のんだ」→ その記録日・タイミングを、飲む時刻（extra の dueHour・dueMinute）で のんだ にする。
 *   飲む時刻が読めなければ記録しない（おくすりタブを開くだけ）
 * - おくすりの通知の「いま のんだ」→ 今の時刻で のんだ にする
 * - 水分の通知の「+◯ml」→ その量を水として記録する（WATER_ACTION_AMOUNTS にある量だけ）
 * - 水分の通知のそのほか → 「飲水量/尿量」タブを開く
 * - それ以外（テスト通知・読めない通知・知らないボタン）→ おくすりタブを開く（記録日が読めなければ ""）
 */
export function resolveTap(extra: unknown, actionId: string | undefined): TapAction {
  const e = readExtra(extra);
  if (e?.kind === "water") {
    const ml = WATER_ACTION_AMOUNTS.find((x) => waterActionId(x) === actionId);
    return ml != null ? { type: "add-water", ml } : { type: "open-home" };
  }
  if (e && actionId === MED_TOOK_NOW_ACTION) {
    return { type: "check-med", date: e.recordDate, timing: e.timing, time: "now" };
  }
  if (e && actionId === MED_TOOK_DUE_ACTION && e.dueHour != null && e.dueMinute != null) {
    const time = { hour: e.dueHour, minute: e.dueMinute };
    return { type: "check-med", date: e.recordDate, timing: e.timing, time };
  }
  return { type: "open-meds", date: e ? e.recordDate : "" };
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
 * - おくすり: その記録日にチェック済みになった・タイミングが消えた・通知設定が外れた
 * - 水分: あとで水を飲んだ（基準の記録が変わった）・せっていでオフにした
 * - どちらも、昨日より前の記録日の分。古い分も消すのは、残った通知がプラグインの保存領域にたまり続けないようにするため
 */
export function deliveredToClear(
  delivered: ReadonlyArray<NotificationLike>,
  timings: Timing[],
  medChecks: MedChecks,
  now: Date,
  water?: WaterReminderInput
): number[] {
  const oldest = addDays(getRecordDate(now), -1);
  const waterKey = waterReminderKey(water);
  const out: number[] = [];
  for (const n of delivered) {
    if (n.id === TEST_NOTIFICATION_ID) continue;
    const extra = readExtra(n.extra);
    if (!extra) continue;
    if (extra.kind === "water") {
      if (extra.key !== waterKey || extra.recordDate < oldest) out.push(n.id);
      continue;
    }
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
