/**
 * おしらせの予約の確かめ（docs/plans/10）。React・Capacitor に依存しない純粋関数群
 * （Android 版の reminderSync と、せっていタブの通知の欄が使う）。
 *
 * - reminderProblems: 通知の状態から、警告（文言と直し方）の一覧を作る。トーストと通知の欄で同じものを使う
 * - verifyTargets: 予約を確かめる通知を選ぶ（確認済みの印が付いたもの・すぐ出るものは除く）
 */
import type { Timing } from "@/types/records";
import type { PlannedReminder } from "./reminders";

/** 通知の状態（useUiStore の NotifStatus のうち、警告の判定に使うもの） */
export interface ReminderCheckInput {
  /** 通知の許可。unknown = まだ確かめていない（警告は出さない） */
  permission: "granted" | "prompt" | "denied" | "unknown";
  exactAlarm: "granted" | "denied" | "unknown";
  /** 「おくすりの通知」チャンネルがオフ */
  channelOff: boolean;
  /** 「水分の通知」チャンネルがオフ */
  waterChannelOff: boolean;
  /** 予約し直しても Android に予約が入らなかった通知の数 */
  missingAlarms: number;
  /** 予約の処理が時間内に終わらなかった */
  timedOut: boolean;
  /** 予約の処理で起きたエラー */
  lastError: string | null;
  /** 水分のおしらせがオン（オフなら「水分の通知」チャンネルは見ない） */
  waterReminder: boolean;
}

export type ReminderProblemKind =
  | "permission-prompt"
  | "permission-denied"
  | "sync-timeout"
  | "sync-error"
  | "not-scheduled"
  | "med-channel-off"
  | "water-channel-off"
  | "exact-alarm";

/**
 * 直すために押すボタン（せっていタブの通知の欄にあるもの）。null はスマホの設定で直す（ボタンなし）
 * - request-permission: 「通知を許可する」
 * - open-app-settings: 「通知の設定をひらく」（アプリの通知設定）
 * - open-channel-settings: 「通知の音を変える」（「おくすりの通知」の設定）
 * - retry: 「予約を やりなおす」
 */
export type ReminderFixAction =
  | "request-permission"
  | "open-app-settings"
  | "open-channel-settings"
  | "retry"
  | null;

export interface ReminderProblem {
  kind: ReminderProblemKind;
  /** 何が起きているか */
  title: string;
  /** どうすれば直るか */
  fix: string;
  action: ReminderFixAction;
}

/** 「予約を やりなおす」ボタンの文字 */
export const RETRY_BUTTON_LABEL = "予約を やりなおす";

const RETRY_FIX = `「${RETRY_BUTTON_LABEL}」を 押してください`;

/**
 * 警告の一覧（上ほど優先。トーストは先頭の1つを出す）。
 * 通知が許可されていないと予約そのものをしないので、そのときは許可の警告（と予約のエラー）だけを返す
 */
export function reminderProblems(input: ReminderCheckInput): ReminderProblem[] {
  const out: ReminderProblem[] = [];
  if (input.permission === "prompt") {
    out.push({
      kind: "permission-prompt",
      title: "通知が まだ 許可されていません",
      fix: "「通知を許可する」を 押してください",
      action: "request-permission",
    });
  } else if (input.permission === "denied") {
    out.push({
      kind: "permission-denied",
      title: "通知が オフに なっています",
      fix: "「通知の設定をひらく」を 押して、通知を オンに してください",
      action: "open-app-settings",
    });
  }
  if (input.timedOut) {
    out.push({
      kind: "sync-timeout",
      title: "おしらせの予約が 終わりませんでした",
      fix: RETRY_FIX,
      action: "retry",
    });
  } else if (input.lastError) {
    out.push({
      kind: "sync-error",
      title: `おしらせの予約で エラーが おきました（${input.lastError}）`,
      fix: RETRY_FIX,
      action: "retry",
    });
  }
  if (input.permission !== "granted") return out;

  if (input.missingAlarms > 0) {
    out.push({
      kind: "not-scheduled",
      title: "おしらせの予約が できていません",
      fix: RETRY_FIX,
      action: "retry",
    });
  }
  if (input.channelOff) {
    out.push({
      kind: "med-channel-off",
      title: "「おくすりの通知」が オフに なっています",
      fix: "「通知の音を変える」を 押して、オンに してください",
      action: "open-channel-settings",
    });
  }
  if (input.waterReminder && input.waterChannelOff) {
    out.push({
      kind: "water-channel-off",
      title: "「水分の通知」が オフに なっています",
      fix: "「通知の設定をひらく」を 押して、「水分の通知」を オンに してください",
      action: "open-app-settings",
    });
  }
  if (input.exactAlarm === "denied") {
    out.push({
      kind: "exact-alarm",
      title: "通知の時刻が おくれることが あります",
      fix: "スマホの 設定 ＞ アプリ ＞ みずログ で「アラームとリマインダー」を 許可してください",
      action: null,
    });
  }
  return out;
}

/**
 * 警告のトーストの文言（1行目 = 何が起きているか、2行目 = 直し方）。
 * 直し方は、せっていタブを開いているとき（`fix`）と、ほかのタブのとき（`fixFromOtherTabs`）の2通り。
 * ボタンで直すものは、ほかのタブではそのボタンがせっていタブにあることを添える（トーストには「せっていを ひらく」が付く）。
 * トーストを出したあとでタブを移ることもあるので、どちらを出すかはトーストを描くときに決める
 */
export function reminderProblemToast(p: ReminderProblem): {
  title: string;
  fix: string;
  fixFromOtherTabs: string;
} {
  return {
    title: `⚠️ ${p.title}`,
    fix: p.fix,
    fixFromOtherTabs: p.action ? `せっていタブで ${p.fix}` : p.fix,
  };
}

/** 「予約を やりなおす」で問題が無かったときのトースト */
export const RETRY_OK_TOAST = "おしらせの予約を 確かめました";

/** 通知を使う設定があるか（どれかのタイミングに通知の設定がある・水分のおしらせがオン）。無ければトーストを出さない */
export function usesReminders(timings: Timing[], waterReminder: boolean): boolean {
  return waterReminder || timings.some((t) => t.reminder != null);
}

/** 確認済みの印のキー。中身（指紋）が変わった通知は、別の予約として確かめ直す */
export function verifyKey(p: Pick<PlannedReminder, "id" | "extra">): string {
  return `${p.id}|${p.extra.fp}`;
}

/** 確かめる余裕。これより早く出る通知は確かめない（確かめている間に出て「無い」になり、予約し直すと二重に出る） */
export const VERIFY_MARGIN_MS = 60_000;

/** 予約を確かめる通知: 確認済みの印が無く、VERIFY_MARGIN_MS より先に出るもの */
export function verifyTargets(
  planned: PlannedReminder[],
  verified: ReadonlySet<string>,
  nowMs: number
): PlannedReminder[] {
  return planned.filter((p) => p.at > nowMs + VERIFY_MARGIN_MS && !verified.has(verifyKey(p)));
}
