import { describe, expect, it } from "vitest";
import type {
  IntakeKind,
  IntakeRecord,
  MedCheckMinutes,
  MedChecks,
  Timing,
  TimingReminder,
  Weekday,
} from "@/types/records";
import {
  ALL_WEEKDAYS,
  REMINDER_HORIZON_DAYS,
  REMINDER_MAX_SCHEDULED,
  WATER_ACTION_AMOUNTS,
} from "../constants";
import { ADVICE_MESSAGES } from "../intakeAdvice";
import {
  MED_TOOK_DUE_ACTION,
  MED_TOOK_NOW_ACTION,
  WATER_ACTION_TYPE,
  medActionTypeId,
  reminderActionTypes,
  resolveTap,
  waterActionId,
  REMINDER_BODY,
  REMINDER_OVERDUE_BODY,
  REMINDER_SRC,
  TEST_NOTIFICATION_ID,
  WATER_REMINDER_BODY,
  isWaterQuietHour,
  waterReminderKey,
  waterReminderText,
  afterBaseCandidates,
  assignIds,
  checkMinuteOf,
  defaultReminder,
  deliveredToClear,
  diffSchedule,
  dueAt,
  dueCheckTime,
  overdueTimings,
  planReminders,
  readExtra,
  reminderId,
  reminderKey,
  reminderSummary,
  reminderText,
  type PlannedReminder,
} from "../reminders";

// 2026-08-14 は金曜（weekday 5）。時刻は端末ローカルで作る（テスト環境のタイムゾーンに依存しない）
const D = "2026-08-14";
const ALL = [...ALL_WEEKDAYS];
const at = (y: number, mo: number, d: number, h: number, mi = 0) => new Date(y, mo - 1, d, h, mi);

function timing(name: string, reminder?: TimingReminder, weekdays: Weekday[] = ALL): Timing {
  return reminder ? { name, weekdays, reminder } : { name, weekdays };
}

function plan(
  timings: Timing[],
  now: Date,
  medChecks: MedChecks = {},
  medCheckMinutes: MedCheckMinutes = {}
): PlannedReminder[] {
  return planReminders({ timings, medChecks, medCheckMinutes, now });
}

const brief = (list: PlannedReminder[]) => list.map((p) => `${p.recordDate} ${p.kind} ${p.timing} ${p.atLocal}`);

/** 飲水・尿量の記録（recordedAt は 'YYYY-MM-DDTHH:mm'） */
let seq = 0;
function intake(recordedAt: string, kind: IntakeKind = "water", ml = 100): IntakeRecord {
  return { id: `i${++seq}`, kind, recordedAt, recordDate: recordedAt.slice(0, 10), ml };
}

/** 水分のおしらせだけを見る（おくすりの通知は無し） */
function planWater(intakes: IntakeRecord[], now: Date, enabled = true): PlannedReminder[] {
  return planReminders({ timings: [], medChecks: {}, medCheckMinutes: {}, now, water: { enabled, intakes } });
}

// ---------------------------------------------------------------------------

describe("planReminders: 時刻指定", () => {
  const T = [timing("朝", { kind: "time", hour: 8, minute: 0 })];

  it("今日から14日分の due と30分後の overdue を早い順に出す", () => {
    const out = plan(T, at(2026, 8, 14, 7));
    expect(out).toHaveLength(REMINDER_HORIZON_DAYS * 2);
    expect(brief(out).slice(0, 3)).toEqual([
      "2026-08-14 due 朝 2026-08-14T08:00",
      "2026-08-14 overdue 朝 2026-08-14T08:30",
      "2026-08-15 due 朝 2026-08-15T08:00",
    ]);
    expect(out[out.length - 1].atLocal).toBe("2026-08-27T08:30");
    expect(out[0].at).toBe(at(2026, 8, 14, 8).getTime());
  });

  it("ちょうどその時刻・それより後の分は入れない（due と overdue の境目）", () => {
    expect(brief(plan(T, at(2026, 8, 14, 8))).slice(0, 1)).toEqual([
      "2026-08-14 overdue 朝 2026-08-14T08:30",
    ]);
    expect(brief(plan(T, at(2026, 8, 14, 8, 29))).slice(0, 1)).toEqual([
      "2026-08-14 overdue 朝 2026-08-14T08:30",
    ]);
    expect(brief(plan(T, at(2026, 8, 14, 8, 30))).slice(0, 1)).toEqual([
      "2026-08-15 due 朝 2026-08-15T08:00",
    ]);
  });

  it("チェック済みの日は出さない（0時のチェックも済み扱い）", () => {
    const out = plan(T, at(2026, 8, 14, 7), { [D]: { 朝: 0 } });
    expect(out[0].recordDate).toBe("2026-08-15");
    expect(out.some((p) => p.recordDate === D)).toBe(false);
  });

  it("別のタイミングのチェックでは消えない", () => {
    const out = plan(T, at(2026, 8, 14, 7), { [D]: { 昼: 12 } });
    expect(out[0].recordDate).toBe(D);
  });

  it("曜日がオフの日は出さない", () => {
    const weekdaysOnly = [timing("朝", { kind: "time", hour: 8, minute: 0 }, [1, 2, 3, 4, 5])];
    const dates = new Set(plan(weekdaysOnly, at(2026, 8, 14, 7)).map((p) => p.recordDate));
    expect(dates.has("2026-08-14")).toBe(true); // 金
    expect(dates.has("2026-08-15")).toBe(false); // 土
    expect(dates.has("2026-08-16")).toBe(false); // 日
    expect(dates.has("2026-08-17")).toBe(true); // 月
  });

  it("通知設定の無いタイミングは出さない", () => {
    expect(plan([timing("朝")], at(2026, 8, 14, 7))).toEqual([]);
  });

  it("昨日 23:45 の分の再通知（今日 0:15）は昨日の記録日のまま出す", () => {
    const late = [timing("ねる前", { kind: "time", hour: 23, minute: 45 })];
    const out = plan(late, at(2026, 8, 15, 0, 5));
    expect(brief(out)[0]).toBe("2026-08-14 overdue ねる前 2026-08-15T00:15");
  });

  it("14日先より後は出さない", () => {
    const out = plan(T, at(2026, 8, 14, 7));
    expect(out.every((p) => p.recordDate <= "2026-08-27")).toBe(true);
  });
});

describe("planReminders: ◯をのんでから N 時間後", () => {
  const T = [timing("朝"), timing("晩", { kind: "after", base: "朝", hours: 12 })];

  it("基準をチェックした時刻（時＋分）＋N時間に due、その30分後に overdue", () => {
    const out = plan(T, at(2026, 8, 14, 9), { [D]: { 朝: 8 } }, { [D]: { 朝: 15 } });
    expect(brief(out)).toEqual([
      "2026-08-14 due 晩 2026-08-14T20:15",
      "2026-08-14 overdue 晩 2026-08-14T20:45",
    ]);
  });

  it("分の記録が無ければ 0 分として計算する", () => {
    const out = plan(T, at(2026, 8, 14, 9), { [D]: { 朝: 8 } });
    expect(out[0].atLocal).toBe("2026-08-14T20:00");
  });

  it("0時を越えても元の記録日の通知として出す", () => {
    const out = plan(T, at(2026, 8, 15, 7), { [D]: { 朝: 20 } }, { [D]: { 朝: 30 } });
    expect(brief(out)).toEqual([
      "2026-08-14 due 晩 2026-08-15T08:30",
      "2026-08-14 overdue 晩 2026-08-15T09:00",
    ]);
  });

  it("0時のチェックも基準になる", () => {
    const out = plan(T, at(2026, 8, 14, 1), { [D]: { 朝: 0 } });
    expect(out[0].atLocal).toBe("2026-08-14T12:00");
  });

  it("基準が未チェックなら出さない。基準をチェックしても自分がチェック済みなら出さない", () => {
    expect(plan(T, at(2026, 8, 14, 9))).toEqual([]);
    expect(plan(T, at(2026, 8, 14, 9), { [D]: { 朝: 8, 晩: 9 } })).toEqual([]);
  });

  it("基準が一覧に無い（読み込み途中などで残った）after は出さない", () => {
    const dangling = [timing("晩", { kind: "after", base: "朝", hours: 12 })];
    expect(plan(dangling, at(2026, 8, 14, 9), { [D]: { 朝: 8 } })).toEqual([]);
  });

  it("曜日オフの日は基準をチェックしていても出さない", () => {
    const sat = [timing("朝"), timing("晩", { kind: "after", base: "朝", hours: 12 }, [6])];
    expect(plan(sat, at(2026, 8, 14, 9), { [D]: { 朝: 8 } })).toEqual([]);
  });
});

describe("planReminders: ID・件数・文言", () => {
  it("ID は 2..2^31-1 で重複せず、テスト通知の ID(1) を使わない", () => {
    const T = ["朝", "昼", "晩", "ねる前"].map((n, i) =>
      timing(n, { kind: "time", hour: 7 + i * 4, minute: 0 })
    );
    const out = plan(T, at(2026, 8, 14, 0));
    const ids = out.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(id).toBeGreaterThanOrEqual(2);
      expect(id).toBeLessThanOrEqual(2 ** 31 - 1);
      expect(id).not.toBe(TEST_NOTIFICATION_ID);
    }
  });

  it("同じ通知は何度計算しても同じ ID（時刻が進んでも変わらない）", () => {
    const T = [timing("朝", { kind: "time", hour: 8, minute: 0 })];
    const a = plan(T, at(2026, 8, 14, 7));
    const b = plan(T, at(2026, 8, 14, 7, 59));
    expect(b.map((p) => p.id)).toEqual(a.map((p) => p.id));
    expect(a[0].id).toBe(reminderId(reminderKey(D, "due", "朝")));
  });

  it("ハッシュが衝突したら次の空き番号へずらす（テスト通知の ID は飛ばす）", () => {
    expect(assignIds(["a", "b", "c"], () => 5)).toEqual([5, 6, 7]);
    expect(assignIds(["a", "b"], () => TEST_NOTIFICATION_ID)).toEqual([2, 3]);
  });

  it("上限 2^31-1 を越えたら 2 へ戻る", () => {
    expect(assignIds(["a", "b", "c"], () => 2 ** 31 - 1)).toEqual([2 ** 31 - 1, 2, 3]);
  });

  it("reminderId は決定的で、キーが違えばふつうは違う ID", () => {
    expect(reminderId("x")).toBe(reminderId("x"));
    const ids = new Set(Array.from({ length: 1000 }, (_, i) => reminderId(reminderKey(D, "due", `t${i}`))));
    expect(ids.size).toBe(1000);
  });

  it(`多すぎるときは早い順に最大 ${REMINDER_MAX_SCHEDULED} 件`, () => {
    const T = Array.from({ length: 10 }, (_, i) =>
      timing(`t${i}`, { kind: "time", hour: 8 + i, minute: 0 })
    );
    const out = plan(T, at(2026, 8, 14, 0));
    expect(out).toHaveLength(REMINDER_MAX_SCHEDULED);
    for (let i = 1; i < out.length; i++) expect(out[i].at).toBeGreaterThanOrEqual(out[i - 1].at);
  });

  it("文言: due は「◯のおくすりの時間です」、overdue は「◯のおくすりがまだです」と別の本文。薬の名前は入れない", () => {
    expect(reminderText("due", "朝")).toEqual({ title: "朝のおくすりの時間です", body: REMINDER_BODY });
    expect(reminderText("overdue", "朝")).toEqual({
      title: "朝のおくすりがまだです",
      body: REMINDER_OVERDUE_BODY,
    });
    expect(REMINDER_BODY).toBe("のんだら ボタンを おしてください");
    expect(REMINDER_OVERDUE_BODY).toBe("おくすりは忘れずにのみましょう");
    const [due, overdue] = plan([timing("晩", { kind: "time", hour: 20, minute: 0 })], at(2026, 8, 14, 7));
    expect([due.title, due.body]).toEqual(["晩のおくすりの時間です", REMINDER_BODY]);
    expect([overdue.title, overdue.body]).toEqual(["晩のおくすりがまだです", REMINDER_OVERDUE_BODY]);
  });

  it("extra に自分の印と、記録日・タイミング・種類・飲む時刻を持つ（再通知も元の飲む時刻）", () => {
    const [p, o] = plan([timing("朝", { kind: "time", hour: 8, minute: 5 })], at(2026, 8, 14, 7));
    expect(p.extra).toMatchObject({
      src: REMINDER_SRC,
      key: reminderKey(D, "due", "朝"),
      recordDate: D,
      timing: "朝",
      kind: "due",
      dueHour: 8,
      dueMinute: 5,
    });
    expect(o.extra).toMatchObject({ kind: "overdue", dueHour: 8, dueMinute: 5 });
    expect(readExtra(JSON.parse(JSON.stringify(p.extra)))).toEqual(p.extra);
  });
});

describe("dueAt / checkMinuteOf", () => {
  it("time はその日の時刻", () => {
    expect(dueAt({ kind: "time", hour: 0, minute: 5 }, D, [], {}, {})).toEqual(at(2026, 8, 14, 0, 5));
  });

  it("checkMinuteOf: 無い・不正なら 0。prototype の名前を拾わない", () => {
    const m = { [D]: { 朝: 15, 昼: 60, 晩: 1.5 } };
    expect(checkMinuteOf(m, D, "朝")).toBe(15);
    expect(checkMinuteOf(m, D, "昼")).toBe(0);
    expect(checkMinuteOf(m, D, "晩")).toBe(0);
    expect(checkMinuteOf(m, D, "toString")).toBe(0);
    expect(checkMinuteOf(m, "2026-08-15", "朝")).toBe(0);
  });
});

// ---------------------------------------------------------------------------

describe("planReminders: 水分のおしらせ", () => {
  it("最後に水を飲んだ記録の3時間後に1件だけ出す（記録の並び順ではなく時刻でいちばん新しいもの）", () => {
    const out = planWater([intake(`${D}T12:30`), intake(`${D}T10:00`)], at(2026, 8, 14, 13));
    expect(brief(out)).toEqual([`${D} water  ${D}T15:30`]);
    expect(out[0].at).toBe(at(2026, 8, 14, 15, 30).getTime());
    expect(out[0].body).toBe(WATER_REMINDER_BODY);
    expect(out[0].extra).toMatchObject({ src: REMINDER_SRC, key: `water|${D}T12:30`, kind: "water", timing: "" });
  });

  it("尿は数えない。尿しか無ければ出さない", () => {
    const water = intake(`${D}T10:00`);
    expect(brief(planWater([water, intake(`${D}T12:00`, "urine")], at(2026, 8, 14, 12, 30)))).toEqual([
      `${D} water  ${D}T13:00`,
    ]);
    expect(planWater([intake(`${D}T12:00`, "urine")], at(2026, 8, 14, 12, 30))).toEqual([]);
  });

  it("オフ・記録なし・水分の入力が無いときは出さない", () => {
    const now = at(2026, 8, 14, 13);
    expect(planWater([intake(`${D}T12:00`)], now, false)).toEqual([]);
    expect(planWater([], now)).toEqual([]);
    expect(plan([], now)).toEqual([]);
  });

  it("時刻が過ぎた分は出さない（ちょうど3時間で消え、その1分前までは出す）", () => {
    const list = [intake(`${D}T10:00`)];
    expect(planWater(list, at(2026, 8, 14, 12, 59))).toHaveLength(1);
    expect(planWater(list, at(2026, 8, 14, 13))).toEqual([]);
    // 前の日の記録から3時間たった分も出さない（飲まないままでも、次は出さない）
    expect(planWater([intake("2026-08-13T13:00")], at(2026, 8, 14, 8))).toEqual([]);
  });

  it("22:00〜6:59 に当たる分は出さない（朝にも回さない）。21:59 と 7:00 は出す", () => {
    const one = (recordedAt: string, now: Date) => brief(planWater([intake(recordedAt)], now));
    expect(one(`${D}T18:59`, at(2026, 8, 14, 19))).toEqual([`${D} water  ${D}T21:59`]);
    expect(one(`${D}T19:00`, at(2026, 8, 14, 19, 1))).toEqual([]);
    expect(one(`${D}T20:30`, at(2026, 8, 14, 20, 31))).toEqual([]); // 23:30
    expect(one(`${D}T03:59`, at(2026, 8, 14, 4))).toEqual([]); // 6:59
    expect(one(`${D}T04:00`, at(2026, 8, 14, 4, 1))).toEqual([`${D} water  ${D}T07:00`]);
    expect(one(`${D}T04:30`, at(2026, 8, 14, 4, 31))).toEqual([`${D} water  ${D}T07:30`]);
    expect(one(`${D}T23:30`, at(2026, 8, 14, 23, 31))).toEqual([]); // 翌 2:30
  });

  it("isWaterQuietHour: 22〜23時と0〜6時", () => {
    const quiet = Array.from({ length: 24 }, (_, h) => h).filter(isWaterQuietHour);
    expect(quiet).toEqual([0, 1, 2, 3, 4, 5, 6, 22, 23]);
  });

  it("文言: タイトルは吹き出しの「促す」文言から1つ（改行なし）で、同じ記録なら何度計算しても同じ", () => {
    const urge = ADVICE_MESSAGES.urge.map((m) => m.replace(/\n/g, ""));
    for (let h = 7; h <= 18; h++) {
      const key = `water|${D}T${String(h).padStart(2, "0")}:00`;
      const { title, body } = waterReminderText(key);
      expect(urge).toContain(title);
      expect(title).not.toContain("\n");
      expect(body).toBe("のんだら 飲水量に 記録しましょう");
      expect(waterReminderText(key)).toEqual({ title, body });
    }
    const list = [intake(`${D}T10:00`)];
    expect(planWater(list, at(2026, 8, 14, 11))).toEqual(planWater(list, at(2026, 8, 14, 12)));
  });

  it("おくすりの通知と同じ一覧に時刻順で入り、ID が重ならない", () => {
    const T = ["朝", "昼", "晩"].map((n, i) => timing(n, { kind: "time", hour: 8 + i * 5, minute: 0 }));
    const out = planReminders({
      timings: T,
      medChecks: {},
      medCheckMinutes: {},
      now: at(2026, 8, 14, 9),
      water: { enabled: true, intakes: [intake(`${D}T09:00`)] },
    });
    expect(brief(out).slice(0, 3)).toEqual([
      `${D} water  ${D}T12:00`,
      `${D} due 昼 ${D}T13:00`,
      `${D} overdue 昼 ${D}T13:30`,
    ]);
    const ids = out.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).not.toContain(TEST_NOTIFICATION_ID);
  });

  it("waterReminderKey: 基準にしている最後の飲水。オフ・記録なしは null", () => {
    const intakes = [intake(`${D}T10:00`), intake(`${D}T11:00`, "urine")];
    expect(waterReminderKey({ enabled: true, intakes })).toBe(`water|${D}T10:00`);
    expect(waterReminderKey({ enabled: false, intakes })).toBeNull();
    expect(waterReminderKey({ enabled: true, intakes: [] })).toBeNull();
    expect(waterReminderKey(undefined)).toBeNull();
  });
});

describe("diffSchedule: 水分のおしらせ", () => {
  const now = at(2026, 8, 14, 10, 30);
  const asPending = (list: PlannedReminder[]) =>
    list.map((p) => ({ id: p.id, extra: JSON.parse(JSON.stringify(p.extra)) }));
  const first = planWater([intake(`${D}T10:00`)], now);

  it("同じ記録のままなら何もしない", () => {
    expect(diffSchedule(planWater([intake(`${D}T10:00`)], now), asPending(first))).toEqual({
      cancel: [],
      schedule: [],
    });
  });

  it("あとで飲んだら、前の予約を取り消して新しい時刻で予約する", () => {
    const next = planWater([intake(`${D}T10:00`), intake(`${D}T10:20`)], now);
    expect(brief(next)).toEqual([`${D} water  ${D}T13:20`]);
    expect(diffSchedule(next, asPending(first))).toEqual({ cancel: [first[0].id], schedule: next });
  });

  it("オフにしたら取り消す", () => {
    expect(diffSchedule(planWater([intake(`${D}T10:00`)], now, false), asPending(first))).toEqual({
      cancel: [first[0].id],
      schedule: [],
    });
  });
});

describe("diffSchedule", () => {
  const T = [timing("朝", { kind: "time", hour: 8, minute: 0 })];
  const now = at(2026, 8, 14, 7);
  const asPending = (list: PlannedReminder[]) =>
    list.map((p) => ({ id: p.id, extra: JSON.parse(JSON.stringify(p.extra)) }));

  it("何も予約していなければ全部予約する", () => {
    const planned = plan(T, now);
    expect(diffSchedule(planned, [])).toEqual({ cancel: [], schedule: planned });
  });

  it("同じ中身が予約済みなら何もしない", () => {
    const planned = plan(T, now);
    expect(diffSchedule(planned, asPending(planned))).toEqual({ cancel: [], schedule: [] });
  });

  it("中身（時刻）が変わったら、同じ ID でも取り消して予約し直す", () => {
    const before = plan(T, now);
    const after = plan([timing("朝", { kind: "time", hour: 8, minute: 30 })], now);
    expect(after.map((p) => p.id)).toEqual(before.map((p) => p.id));
    const { cancel, schedule } = diffSchedule(after, asPending(before));
    expect(cancel.sort()).toEqual(before.map((p) => p.id).sort());
    expect(schedule).toEqual(after);
  });

  it("チェックして計画から消えた通知は取り消す", () => {
    const before = plan(T, now);
    const after = plan(T, now, { [D]: { 朝: 8 } });
    const { cancel, schedule } = diffSchedule(after, asPending(before));
    expect(cancel.sort()).toEqual(before.filter((p) => p.recordDate === D).map((p) => p.id).sort());
    expect(schedule).toEqual([]);
  });

  it("ほかのアプリ由来・extra の無い通知・テスト通知は触らない", () => {
    const planned = plan(T, now);
    const foreign = [
      { id: 12345 },
      { id: 777, extra: { src: "other" } },
      { id: TEST_NOTIFICATION_ID, extra: { src: REMINDER_SRC } },
    ];
    expect(diffSchedule(planned, [...asPending(planned), ...foreign])).toEqual({
      cancel: [],
      schedule: [],
    });
  });
});

describe("deliveredToClear", () => {
  const T = [timing("朝", { kind: "time", hour: 8, minute: 0 })];
  const delivered = plan(T, at(2026, 8, 14, 7))
    .filter((p) => p.recordDate === D)
    .map((p) => ({ id: p.id, extra: p.extra }));
  const now = at(2026, 8, 14, 9);

  it("チェック済みになった記録日の通知を消す。未チェックなら残す", () => {
    expect(deliveredToClear(delivered, T, {}, now)).toEqual([]);
    expect(deliveredToClear(delivered, T, { [D]: { 朝: 8 } }, now).sort()).toEqual(
      delivered.map((n) => n.id).sort()
    );
  });

  it("タイミングが消えた・通知設定が外れたら消す", () => {
    expect(deliveredToClear(delivered, [], {}, now)).toHaveLength(delivered.length);
    expect(deliveredToClear(delivered, [timing("朝")], {}, now)).toHaveLength(delivered.length);
  });

  it("未チェックでも、昨日より前の記録日の分は消す（昨日の分は残す）", () => {
    expect(deliveredToClear(delivered, T, {}, at(2026, 8, 15, 9))).toEqual([]);
    expect(deliveredToClear(delivered, T, {}, at(2026, 8, 16, 0)).sort()).toEqual(
      delivered.map((n) => n.id).sort()
    );
  });

  it("自分の通知以外とテスト通知は触らない", () => {
    expect(
      deliveredToClear(
        [{ id: 5 }, { id: 6, extra: { src: "x" } }, { id: TEST_NOTIFICATION_ID, extra: delivered[0].extra }],
        [],
        {},
        now
      )
    ).toEqual([]);
  });
});

describe("deliveredToClear: 水分のおしらせ", () => {
  const base = [intake(`${D}T10:00`)];
  const [shown] = planWater(base, at(2026, 8, 14, 10, 30)); // 13:00 に出た通知
  const delivered = [{ id: shown.id, extra: JSON.parse(JSON.stringify(shown.extra)) }];
  const after = at(2026, 8, 14, 13, 5);
  const clear = (intakes: IntakeRecord[], now = after, enabled = true) =>
    deliveredToClear(delivered, [], {}, now, { enabled, intakes });

  it("まだ飲んでいなければ残す（時刻を過ぎて計画から消えても消さない）", () => {
    expect(planWater(base, after)).toEqual([]);
    expect(clear(base)).toEqual([]);
  });

  it("あとで水を飲んだら消す。尿の記録では消さない", () => {
    expect(clear([...base, intake(`${D}T13:03`)])).toEqual([shown.id]);
    expect(clear([...base, intake(`${D}T13:03`, "urine")])).toEqual([]);
  });

  it("オフにしたら消す（水分の入力が無いときも消す）", () => {
    expect(clear(base, after, false)).toEqual([shown.id]);
    expect(deliveredToClear(delivered, [], {}, after)).toEqual([shown.id]);
  });

  it("昨日の分は残し、それより前は消す", () => {
    expect(clear(base, at(2026, 8, 15, 9))).toEqual([]);
    expect(clear(base, at(2026, 8, 16, 0))).toEqual([shown.id]);
  });

  it("おくすりの通知は、タイミングが無くても水分の判定では消さない（おくすりの判定に従う）", () => {
    const T = [timing("朝", { kind: "time", hour: 8, minute: 0 })];
    const [med] = plan(T, at(2026, 8, 14, 7));
    const both = [...delivered, { id: med.id, extra: med.extra }];
    expect(deliveredToClear(both, T, {}, after, { enabled: true, intakes: base })).toEqual([]);
  });
});

describe("readExtra", () => {
  it("形が合わなければ null（throw しない）", () => {
    for (const bad of [null, undefined, 1, "x", [], {}, { src: REMINDER_SRC }]) {
      expect(readExtra(bad)).toBeNull();
    }
    expect(
      readExtra({ src: REMINDER_SRC, key: "k", fp: "f", recordDate: D, timing: "朝", kind: "late" })
    ).toBeNull();
  });

  it("飲む時刻（dueHour・dueMinute）が無い・不正でも通知として読む（飲む時刻だけ落とす）", () => {
    const base = { src: REMINDER_SRC, key: "k", fp: "f", recordDate: D, timing: "朝", kind: "due" };
    expect(readExtra(base)).toEqual(base);
    for (const bad of [
      { dueHour: 24, dueMinute: 0 },
      { dueHour: 8, dueMinute: 60 },
      { dueHour: -1, dueMinute: 0 },
      { dueHour: 8.5, dueMinute: 0 },
      { dueHour: "8", dueMinute: 0 },
      { dueHour: 8 },
    ]) {
      expect(readExtra({ ...base, ...bad })).toEqual(base);
    }
    expect(readExtra({ ...base, dueHour: 0, dueMinute: 0 })).toEqual({ ...base, dueHour: 0, dueMinute: 0 });
  });

  it("水分のおしらせ（kind water・timing 空）も読める", () => {
    const [p] = planWater([intake(`${D}T10:00`)], at(2026, 8, 14, 11));
    expect(readExtra(JSON.parse(JSON.stringify(p.extra)))).toEqual(p.extra);
    expect(p.extra).toMatchObject({ kind: "water", timing: "", recordDate: D });
  });
});

describe("通知のボタン", () => {
  const T = [timing("朝", { kind: "time", hour: 8, minute: 0 })];
  const WATER_TYPE = {
    id: WATER_ACTION_TYPE,
    actions: [
      { id: "water-100", title: "+100ml" },
      { id: "water-150", title: "+150ml" },
      { id: "water-200", title: "+200ml" },
    ],
  };
  const medType = (id: string, time: string) => ({
    id,
    actions: [
      { id: MED_TOOK_DUE_ACTION, title: `${time} に のんだ` },
      { id: MED_TOOK_NOW_ACTION, title: "いま のんだ" },
    ],
  });

  it("medActionTypeId: 飲む時刻ごとの組（時・分は2桁）", () => {
    expect(medActionTypeId(8, 0)).toBe("mizu-log-med-0800");
    expect(medActionTypeId(21, 15)).toBe("mizu-log-med-2115");
    expect(medActionTypeId(0, 5)).toBe("mizu-log-med-0005");
  });

  it("reminderActionTypes: 水分の組と、おくすりの飲む時刻ごとの組（同じ時刻は1つ。N時間後は分まで）", () => {
    const planned = plan(
      [timing("朝", { kind: "time", hour: 8, minute: 0 }), timing("晩", { kind: "after", base: "朝", hours: 12 })],
      at(2026, 8, 14, 10),
      { [D]: { 朝: 9 } },
      { [D]: { 朝: 15 } }
    );
    // 晩 21:15（due・overdue）と、翌日以降の朝 8:00（何日分あっても組は1つ）
    expect(reminderActionTypes(planned)).toEqual([
      WATER_TYPE,
      medType("mizu-log-med-2115", "21:15"),
      medType("mizu-log-med-0800", "8:00"),
    ]);
  });

  it("reminderActionTypes: おくすりの予約が無くても水分の組は渡す", () => {
    expect(reminderActionTypes([])).toEqual([WATER_TYPE]);
  });

  it("planReminders: おくすり（due・overdue）には飲む時刻の組、水分には水分の組を付ける", () => {
    const out = planReminders({
      timings: T,
      medChecks: {},
      medCheckMinutes: {},
      now: at(2026, 8, 14, 7),
      water: { enabled: true, intakes: [intake(`${D}T06:30`)] },
    });
    expect(out.slice(0, 3).map((p) => [p.kind, p.atLocal, p.actionTypeId])).toEqual([
      ["due", `${D}T08:00`, "mizu-log-med-0800"],
      ["overdue", `${D}T08:30`, "mizu-log-med-0800"],
      ["water", `${D}T09:30`, WATER_ACTION_TYPE],
    ]);
  });

  it("ボタンの組が違う予約（ボタンを付ける前・「のんだ！」1つだった頃）は、予約し直して今のボタンにする", () => {
    const planned = plan(T, at(2026, 8, 14, 7));
    const olds = [
      // ボタンを付ける前の指紋の形（キー|時刻|タイトル|本文）
      (p: PlannedReminder) => `${p.extra.key}|${p.at}|${p.title}|${p.body}`,
      // 「のんだ！」1つの組だった頃
      (p: PlannedReminder) => `${p.extra.key}|${p.at}|${p.title}|${p.body}|mizu-log-med`,
    ];
    for (const fp of olds) {
      const old = planned.map((p) => ({ id: p.id, extra: { ...p.extra, fp: fp(p) } }));
      const { cancel, schedule } = diffSchedule(planned, old);
      expect(cancel.sort()).toEqual(planned.map((p) => p.id).sort());
      expect(schedule).toEqual(planned);
    }
  });
});

describe("resolveTap（通知やそのボタンを押したとき）", () => {
  const T = [timing("朝", { kind: "time", hour: 8, minute: 5 })];
  const [due, overdue] = plan(T, at(2026, 8, 14, 7)).map((p) => JSON.parse(JSON.stringify(p.extra)));
  const [w] = planWater([intake(`${D}T10:00`)], at(2026, 8, 14, 11));
  const water = JSON.parse(JSON.stringify(w.extra));
  const checkAt = (time: { hour: number; minute: number } | "now") => ({
    type: "check-med",
    date: D,
    timing: "朝",
    time,
  });

  it("おくすりの通知: 「8:05 に のんだ」は飲む時刻、「いま のんだ」は今の時刻で のんだ に。通知そのものはおくすりタブを開く", () => {
    expect(resolveTap(due, MED_TOOK_DUE_ACTION)).toEqual(checkAt({ hour: 8, minute: 5 }));
    expect(resolveTap(due, MED_TOOK_NOW_ACTION)).toEqual(checkAt("now"));
    expect(resolveTap(due, "tap")).toEqual({ type: "open-meds", date: D });
    expect(resolveTap(due, undefined)).toEqual({ type: "open-meds", date: D });
  });

  it("再通知（まだです）も同じ。「8:05 に のんだ」は再通知の時刻（8:35）ではなく元の飲む時刻", () => {
    expect(overdue.kind).toBe("overdue");
    expect(resolveTap(overdue, MED_TOOK_DUE_ACTION)).toEqual(checkAt({ hour: 8, minute: 5 }));
    expect(resolveTap(overdue, MED_TOOK_NOW_ACTION)).toEqual(checkAt("now"));
  });

  it("飲む時刻が読めない通知の「8:00 に のんだ」は記録しない（おくすりタブを開くだけ）", () => {
    const noDue = { ...due };
    delete noDue.dueHour;
    delete noDue.dueMinute;
    expect(resolveTap(noDue, MED_TOOK_DUE_ACTION)).toEqual({ type: "open-meds", date: D });
    expect(resolveTap({ ...due, dueHour: 24 }, MED_TOOK_DUE_ACTION)).toEqual({ type: "open-meds", date: D });
    // 「いま のんだ」は飲む時刻を使わないので記録する
    expect(resolveTap(noDue, MED_TOOK_NOW_ACTION)).toEqual(checkAt("now"));
  });

  it("水分の通知: 「+◯ml」はその量を記録、通知そのものは「飲水量/尿量」タブを開く", () => {
    for (const ml of WATER_ACTION_AMOUNTS) {
      expect(resolveTap(water, waterActionId(ml))).toEqual({ type: "add-water", ml });
    }
    expect(resolveTap(water, "tap")).toEqual({ type: "open-home" });
  });

  it("知らないボタン・ほかの種類の通知のボタンでは記録しない（画面だけ開く）", () => {
    expect(resolveTap(water, "water-999")).toEqual({ type: "open-home" });
    expect(resolveTap(water, MED_TOOK_DUE_ACTION)).toEqual({ type: "open-home" });
    expect(resolveTap(water, MED_TOOK_NOW_ACTION)).toEqual({ type: "open-home" });
    expect(resolveTap(due, waterActionId(100))).toEqual({ type: "open-meds", date: D });
    // 「のんだ！」1つだった頃のボタン
    expect(resolveTap(due, "took")).toEqual({ type: "open-meds", date: D });
  });

  it("テスト通知・読めない通知は、記録せずおくすりタブを開く（記録日なし = 今日）", () => {
    expect(resolveTap({ src: "mizu-log-test" }, MED_TOOK_NOW_ACTION)).toEqual({ type: "open-meds", date: "" });
    expect(resolveTap(undefined, "tap")).toEqual({ type: "open-meds", date: "" });
  });
});

describe("reminderSummary（おくすりのチェック画面の表示）", () => {
  const T = [timing("朝"), timing("晩", { kind: "after", base: "朝", hours: 12 })];

  it("時刻指定はその時刻（分は2桁）", () => {
    expect(reminderSummary({ kind: "time", hour: 8, minute: 5 }, D, T, {}, {})).toEqual({
      time: "8:05",
      note: "",
    });
    expect(reminderSummary({ kind: "time", hour: 0, minute: 0 }, D, T, {}, {}).time).toBe("0:00");
  });

  it("◯時間後: 基準が未チェックなら時刻は null、チェック済みなら時刻と根拠", () => {
    const r = { kind: "after", base: "朝", hours: 12 } as const;
    expect(reminderSummary(r, D, T, {}, {})).toEqual({ time: null, note: "朝をのんでから12時間後" });
    expect(reminderSummary(r, D, T, { [D]: { 朝: 8 } }, { [D]: { 朝: 15 } })).toEqual({
      time: "20:15",
      note: "朝をのんでから12時間後",
    });
  });

  it("0時を越えたら「翌」を付ける", () => {
    const r = { kind: "after", base: "朝", hours: 12 } as const;
    expect(reminderSummary(r, D, T, { [D]: { 朝: 20 } }, { [D]: { 朝: 30 } }).time).toBe("翌 8:30");
  });
});

describe("dueCheckTime（おくすりのチェック行の「8:00 に のんだ！」）", () => {
  const T = [timing("朝"), timing("晩", { kind: "after", base: "朝", hours: 12 })];
  const r11 = { kind: "time", hour: 11, minute: 0 } as const;

  it("おしらせの時刻を過ぎていれば、その時刻（時・分）を返す", () => {
    expect(dueCheckTime(r11, D, T, {}, {}, 13, at(2026, 8, 14, 13, 30))).toEqual({ hour: 11, minute: 0 });
    expect(
      dueCheckTime({ kind: "time", hour: 8, minute: 5 }, D, T, {}, {}, 13, at(2026, 8, 14, 13, 30))
    ).toEqual({ hour: 8, minute: 5 });
  });

  it("おしらせの時刻ちょうどは過ぎた扱い（出す）", () => {
    expect(dueCheckTime(r11, D, T, {}, {}, 12, at(2026, 8, 14, 11, 0))).toEqual({ hour: 11, minute: 0 });
  });

  it("おしらせの時刻がまだなら null", () => {
    expect(dueCheckTime(r11, D, T, {}, {}, 10, at(2026, 8, 14, 10, 59))).toBeNull();
  });

  it("「のんだ！」で記録する時（selHour）と同じ時なら null（どちらでも同じ「◯時にのんだ」になる）", () => {
    expect(dueCheckTime(r11, D, T, {}, {}, 11, at(2026, 8, 14, 11, 5))).toBeNull();
    // 上の時の欄を11時にしていれば、今が13時でも同じ
    expect(dueCheckTime(r11, D, T, {}, {}, 11, at(2026, 8, 14, 13, 30))).toBeNull();
  });

  it("0時のおしらせも扱う（hour 0 は正当な値）", () => {
    const r0 = { kind: "time", hour: 0, minute: 30 } as const;
    expect(dueCheckTime(r0, D, T, {}, {}, 2, at(2026, 8, 14, 2, 0))).toEqual({ hour: 0, minute: 30 });
  });

  it("前の日を見ているときは、おしらせの時刻はもう過ぎているので出す", () => {
    expect(dueCheckTime(r11, "2026-08-13", T, {}, {}, 13, at(2026, 8, 14, 9, 0))).toEqual({
      hour: 11,
      minute: 0,
    });
  });

  it("◯時間後: 基準が未チェックなら時刻が決まらないので null", () => {
    const r = { kind: "after", base: "朝", hours: 12 } as const;
    expect(dueCheckTime(r, D, T, {}, {}, 23, at(2026, 8, 14, 23, 0))).toBeNull();
  });

  it("◯時間後: 基準のチェック時刻（時・分）＋ N 時間を過ぎていれば、その時刻を返す", () => {
    const r = { kind: "after", base: "朝", hours: 12 } as const;
    const checks = { [D]: { 朝: 8 } };
    const minutes = { [D]: { 朝: 15 } };
    expect(dueCheckTime(r, D, T, checks, minutes, 21, at(2026, 8, 14, 21, 0))).toEqual({
      hour: 20,
      minute: 15,
    });
    // 20:15 の1分前はまだ（上の時の欄は別の時にして、時が同じだから null になるのと分ける）
    expect(dueCheckTime(r, D, T, checks, minutes, 19, at(2026, 8, 14, 20, 14))).toBeNull();
  });
});

describe("overdueTimings（ホームの猫が ぐったりする: おしらせの時刻から30分たっても まだ）", () => {
  const T = [
    timing("朝", { kind: "time", hour: 8, minute: 0 }),
    timing("昼", { kind: "time", hour: 12, minute: 0 }),
    timing("晩", { kind: "after", base: "朝", hours: 10 }),
    timing("ねる前"),
  ];

  it("時刻から30分たつまでは数えない。ちょうど30分から数える", () => {
    expect(overdueTimings(T, {}, {}, D, at(2026, 8, 14, 8, 29))).toEqual([]);
    expect(overdueTimings(T, {}, {}, D, at(2026, 8, 14, 8, 30))).toEqual(["朝"]);
  });

  it("まだ時刻の来ていないおくすりは数えない（昼は 12:30 から）", () => {
    expect(overdueTimings(T, {}, {}, D, at(2026, 8, 14, 12, 29))).toEqual(["朝"]);
    expect(overdueTimings(T, {}, {}, D, at(2026, 8, 14, 12, 30))).toEqual(["朝", "昼"]);
  });

  it("のんだ になっていれば数えない（hour 0 も のんだ）", () => {
    const checks = { [D]: { 朝: 0 } };
    // 朝は数えない。晩（朝の 0:00 から10時間後 = 10:00）は 10:30 を過ぎたので数える
    expect(overdueTimings(T, checks, {}, D, at(2026, 8, 14, 13, 0))).toEqual(["昼", "晩"]);
  });

  it("おしらせを設定していないおくすりは数えない（ねる前）", () => {
    expect(overdueTimings(T, {}, {}, D, at(2026, 8, 14, 23, 59))).not.toContain("ねる前");
  });

  it("◯時間後: 基準が未チェックなら時刻が決まらないので数えない。基準のチェック時刻＋N時間＋30分から数える", () => {
    expect(overdueTimings(T, {}, {}, D, at(2026, 8, 14, 23, 0))).not.toContain("晩");
    const checks = { [D]: { 朝: 8 } };
    const minutes = { [D]: { 朝: 15 } };
    expect(overdueTimings(T, checks, minutes, D, at(2026, 8, 14, 18, 44))).toEqual(["昼"]);
    expect(overdueTimings(T, checks, minutes, D, at(2026, 8, 14, 18, 45))).toEqual(["昼", "晩"]);
  });

  it("その日の曜日に飲まないおくすりは数えない（2026-08-14 は金曜）", () => {
    const monOnly = [timing("朝", { kind: "time", hour: 8, minute: 0 }, [1])];
    expect(overdueTimings(monOnly, {}, {}, D, at(2026, 8, 14, 12, 0))).toEqual([]);
  });
});

describe("defaultReminder / afterBaseCandidates", () => {
  const T = [timing("朝"), timing("昼"), timing("晩")];

  it("time は 8:00", () => {
    expect(defaultReminder("time", T, "晩")).toEqual({ kind: "time", hour: 8, minute: 0 });
  });

  it("after は一つ上のタイミング＋12時間。先頭なら一つ下", () => {
    expect(defaultReminder("after", T, "晩")).toEqual({ kind: "after", base: "昼", hours: 12 });
    expect(defaultReminder("after", T, "朝")).toEqual({ kind: "after", base: "昼", hours: 12 });
  });

  it("ほかにタイミングが無ければ after は null", () => {
    expect(defaultReminder("after", [timing("朝")], "朝")).toBeNull();
  });

  it("基準の候補は自分以外（マスタ順）", () => {
    expect(afterBaseCandidates(T, "昼")).toEqual(["朝", "晩"]);
  });
});
