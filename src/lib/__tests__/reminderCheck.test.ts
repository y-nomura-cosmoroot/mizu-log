import { describe, expect, it } from "vitest";
import type { Timing } from "@/types/records";
import { ALL_WEEKDAYS } from "../constants";
import {
  RETRY_BUTTON_LABEL,
  VERIFY_MARGIN_MS,
  reminderProblemToast,
  reminderProblems,
  usesReminders,
  verifyKey,
  verifyTargets,
  type ReminderCheckInput,
} from "../reminderCheck";
import { planReminders, type PlannedReminder } from "../reminders";

/** 問題が何も無い状態 */
const OK: ReminderCheckInput = {
  permission: "granted",
  exactAlarm: "granted",
  channelOff: false,
  waterChannelOff: false,
  missingAlarms: 0,
  timedOut: false,
  lastError: null,
  waterReminder: false,
};

const kinds = (input: Partial<ReminderCheckInput>) =>
  reminderProblems({ ...OK, ...input }).map((p) => p.kind);

describe("reminderProblems", () => {
  it("問題が無ければ空。まだ確かめていない（unknown）も出さない", () => {
    expect(kinds({})).toEqual([]);
    expect(kinds({ permission: "unknown", exactAlarm: "unknown" })).toEqual([]);
  });

  it("未許可は「通知を許可する」、拒否は「通知の設定をひらく」で直す", () => {
    const [prompt] = reminderProblems({ ...OK, permission: "prompt" });
    expect(prompt).toMatchObject({ kind: "permission-prompt", action: "request-permission" });
    expect(prompt.fix).toContain("「通知を許可する」");
    const [denied] = reminderProblems({ ...OK, permission: "denied" });
    expect(denied).toMatchObject({ kind: "permission-denied", action: "open-app-settings" });
    expect(denied.fix).toContain("「通知の設定をひらく」");
  });

  it("未許可なら予約をしないので、チャンネル・時刻・予約できていないは出さない（予約のエラーは出す）", () => {
    const all = { channelOff: true, waterChannelOff: true, waterReminder: true, exactAlarm: "denied" as const, missingAlarms: 2 };
    expect(kinds({ ...all, permission: "denied" })).toEqual(["permission-denied"]);
    expect(kinds({ ...all, permission: "prompt", lastError: "x" })).toEqual(["permission-prompt", "sync-error"]);
  });

  it("予約が入らない・エラー・時間切れは「予約を やりなおす」で直す", () => {
    for (const input of [{ missingAlarms: 1 }, { lastError: "boom" }, { timedOut: true }]) {
      const [p] = reminderProblems({ ...OK, ...input });
      expect(p.action).toBe("retry");
      expect(p.fix).toBe(`「${RETRY_BUTTON_LABEL}」を 押してください`);
    }
    expect(reminderProblems({ ...OK, lastError: "boom" })[0].title).toBe(
      "おしらせの予約で エラーが おきました（boom）"
    );
  });

  it("時間切れのときはエラーを重ねて出さない", () => {
    expect(kinds({ timedOut: true, lastError: "boom" })).toEqual(["sync-timeout"]);
  });

  it("「水分の通知」がオフでも、水分のおしらせがオフなら出さない", () => {
    expect(kinds({ waterChannelOff: true })).toEqual([]);
    expect(kinds({ waterChannelOff: true, waterReminder: true })).toEqual(["water-channel-off"]);
  });

  it("正確な時刻で予約できないときは、スマホの設定で直す（ボタンなし）", () => {
    const [p] = reminderProblems({ ...OK, exactAlarm: "denied" });
    expect(p).toMatchObject({ kind: "exact-alarm", action: null });
    expect(p.fix).toContain("アラームとリマインダー");
  });

  it("並び順: 許可 → 予約の処理 → 予約できていない → チャンネル → 時刻", () => {
    expect(
      kinds({
        lastError: "x",
        missingAlarms: 1,
        channelOff: true,
        waterChannelOff: true,
        waterReminder: true,
        exactAlarm: "denied",
      })
    ).toEqual(["sync-error", "not-scheduled", "med-channel-off", "water-channel-off", "exact-alarm"]);
  });
});

describe("reminderProblemToast", () => {
  it("1行目は何が起きているか、2行目は直し方。ボタンで直すものは、ほかのタブでは せっていタブにあることを添える", () => {
    const [p] = reminderProblems({ ...OK, missingAlarms: 1 });
    expect(reminderProblemToast(p)).toEqual({
      title: "⚠️ おしらせの予約が できていません",
      fix: "「予約を やりなおす」を 押してください",
      fixFromOtherTabs: "せっていタブで 「予約を やりなおす」を 押してください",
    });
  });

  it("スマホの設定で直すものは、どのタブでも直し方だけ", () => {
    const [p] = reminderProblems({ ...OK, exactAlarm: "denied" });
    const fix = "スマホの 設定 ＞ アプリ ＞ みずログ で「アラームとリマインダー」を 許可してください";
    expect(reminderProblemToast(p)).toEqual({
      title: "⚠️ 通知の時刻が おくれることが あります",
      fix,
      fixFromOtherTabs: fix,
    });
  });
});

describe("usesReminders", () => {
  const ALL = [...ALL_WEEKDAYS];
  const plain: Timing = { name: "朝", weekdays: ALL };
  const withReminder: Timing = { name: "晩", weekdays: ALL, reminder: { kind: "time", hour: 20, minute: 0 } };

  it("どれかのタイミングに通知の設定があるか、水分のおしらせがオンなら true", () => {
    expect(usesReminders([plain], false)).toBe(false);
    expect(usesReminders([plain, withReminder], false)).toBe(true);
    expect(usesReminders([plain], true)).toBe(true);
    expect(usesReminders([], false)).toBe(false);
  });
});

describe("verifyTargets", () => {
  // 2026-08-14 10:00 に、8:00・20:00・22:00 の通知を計画する
  const now = new Date(2026, 7, 14, 10, 0);
  const ALL = [...ALL_WEEKDAYS];
  const planned: PlannedReminder[] = planReminders({
    timings: [
      { name: "晩", weekdays: ALL, reminder: { kind: "time", hour: 20, minute: 0 } },
      { name: "寝る前", weekdays: ALL, reminder: { kind: "time", hour: 22, minute: 0 } },
    ],
    medChecks: {},
    medCheckMinutes: {},
    now,
  });

  it("確認済みの印が無いものを全部返す", () => {
    expect(verifyTargets(planned, new Set(), now.getTime())).toEqual(planned);
  });

  it("確認済みの印が付いたものは除く", () => {
    const verified = new Set([verifyKey(planned[0])]);
    expect(verifyTargets(planned, verified, now.getTime())).toEqual(planned.slice(1));
  });

  it("中身（指紋）が変わった通知は、印があっても別の予約として確かめる", () => {
    const changed = { ...planned[0], extra: { ...planned[0].extra, fp: "changed" } };
    const verified = new Set([verifyKey(planned[0])]);
    expect(verifyTargets([changed], verified, now.getTime())).toEqual([changed]);
  });

  it("VERIFY_MARGIN_MS 以内に出るものは確かめない（確かめている間に出て、予約し直すと二重に出るため）", () => {
    const first = planned[0];
    expect(verifyTargets([first], new Set(), first.at - VERIFY_MARGIN_MS)).toEqual([]);
    expect(verifyTargets([first], new Set(), first.at - VERIFY_MARGIN_MS - 1)).toEqual([first]);
  });
});
