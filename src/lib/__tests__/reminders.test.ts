import { describe, expect, it } from "vitest";
import type { MedCheckMinutes, MedChecks, Timing, TimingReminder, Weekday } from "@/types/records";
import { ALL_WEEKDAYS, REMINDER_HORIZON_DAYS, REMINDER_MAX_SCHEDULED } from "../constants";
import {
  REMINDER_BODY,
  REMINDER_SRC,
  TEST_NOTIFICATION_ID,
  afterBaseCandidates,
  assignIds,
  checkMinuteOf,
  defaultReminder,
  deliveredToClear,
  diffSchedule,
  dueAt,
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

  it("文言: due は「◯のおくすりの時間です」、overdue は「◯のおくすりがまだです」。薬の名前は入れない", () => {
    expect(reminderText("due", "朝")).toEqual({ title: "朝のおくすりの時間です", body: REMINDER_BODY });
    expect(reminderText("overdue", "朝")).toEqual({ title: "朝のおくすりがまだです", body: REMINDER_BODY });
    expect(REMINDER_BODY).toBe("のんだら「のんだ！」をおしてください");
    const [due, overdue] = plan([timing("晩", { kind: "time", hour: 20, minute: 0 })], at(2026, 8, 14, 7));
    expect([due.title, due.body]).toEqual(["晩のおくすりの時間です", REMINDER_BODY]);
    expect([overdue.title, overdue.body]).toEqual(["晩のおくすりがまだです", REMINDER_BODY]);
  });

  it("extra に自分の印と、記録日・タイミング・種類を持つ", () => {
    const [p] = plan([timing("朝", { kind: "time", hour: 8, minute: 0 })], at(2026, 8, 14, 7));
    expect(p.extra).toMatchObject({
      src: REMINDER_SRC,
      key: reminderKey(D, "due", "朝"),
      recordDate: D,
      timing: "朝",
      kind: "due",
    });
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

describe("readExtra", () => {
  it("形が合わなければ null（throw しない）", () => {
    for (const bad of [null, undefined, 1, "x", [], {}, { src: REMINDER_SRC }]) {
      expect(readExtra(bad)).toBeNull();
    }
    expect(
      readExtra({ src: REMINDER_SRC, key: "k", fp: "f", recordDate: D, timing: "朝", kind: "late" })
    ).toBeNull();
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
