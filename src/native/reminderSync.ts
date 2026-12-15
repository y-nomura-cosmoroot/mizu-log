/**
 * 飲み忘れ通知の予約を、今の記録に合わせて作り直す（Android ビルドでだけ動的 import される）。
 *
 * 流れ（syncOnce）: 許可を確かめる → planReminders で「出すべき通知」を計算 → 予約中との差分だけ
 * 取り消し・予約（diffSchedule）→ Android に予約が実際に入っているかを確かめる（verifySchedule）→
 * 要らなくなった表示済みの通知を消す（deliveredToClear）→ 状態を useUiStore.notif に書く。
 * 宣言的に作り直すので、チェック・マスタ変更・日付の変化のどれでも同じ経路。
 *
 * - 同期は同時に1つだけ。走っている間に頼まれたら、終わったあとにもう1回だけ回す
 * - 1回の同期は SYNC_TIMEOUT_MS で打ち切る（プラグインが返事をしないまま、以降の同期が止まらないように）
 * - 例外はここで全部受け止めて notif.lastError に書く（記録の操作は止めない）
 * - 通知が未許可なら予約しない（プラグインが勝手に許可ダイアログを出すため）
 * - 終わったら警告（reminderProblems）があればトーストで知らせる（reportProblems。docs/plans/10）
 */
import { TOAST_NOTIFICATION_MS, TOAST_REMINDER_PROBLEM_MS } from "@/lib/constants";
import { hasCheck } from "@/lib/meds";
import {
  RETRY_OK_TOAST,
  reminderProblems,
  reminderProblemToast,
  usesReminders,
  verifyKey,
  verifyTargets,
} from "@/lib/reminderCheck";
import {
  deliveredToClear,
  diffSchedule,
  planReminders,
  reminderActionTypes,
  resolveTap,
  type MedCheckTime,
  type PlannedReminder,
} from "@/lib/reminders";
import { getRecordDate, targetMinute } from "@/lib/time";
import { intakeToastText, medAlreadyCheckedToastText, medCheckToastText } from "@/lib/toastText";
import { useAppStore } from "@/stores/useAppStore";
import type { IntakeRecord, RecordDate } from "@/types/records";
import { useUiStore, type NotifStatus } from "@/stores/useUiStore";
import * as N from "./notifications";

/** 記録が変わってから同期するまで待つ時間（連打・続けての入力をまとめる） */
const DEBOUNCE_MS = 500;
/** 1回の同期の上限。越えたら打ち切って「予約が 終わりませんでした」を出す */
const SYNC_TIMEOUT_MS = 20_000;
/** 最初の自動の許可ダイアログを出したかの印（2回目以降は状態パネルのボタンからだけ聞く） */
const ASKED_KEY = "mizu-log.notifAsked";

/**
 * 同期を頼んだきっかけ。トーストを出すかの判断に使う（強い順に manual > open > change）
 * - open: アプリを開いた・戻った / manual: 「予約を やりなおす」 / change: 記録や設定が変わった
 */
export type SyncReason = "change" | "open" | "manual";
const REASON_RANK: Record<SyncReason, number> = { change: 0, open: 1, manual: 2 };

/**
 * この起動で確かめて、Android に予約が入っていた通知（verifyKey = `${id}|${指紋}`）。次からは確かめない。
 * 保存しない: 強制停止・再起動・更新で予約が消えるときはアプリも終わるので、次の起動で全部を1回確かめ直せば見逃さない
 */
const verified = new Set<string>();
/** 「予約を やりなおす」で、次の同期の前に印を全部外す */
let resetVerified = false;
/** 同期の世代。打ち切った同期は世代が古くなり、次のプラグイン呼び出しの後で止まる */
let generation = 0;
/** 打ち切った同期を止めるための例外（エラーとしては扱わない） */
class SyncAborted extends Error {}
/** 前回の同期の後の警告の種類（変わったときだけ、記録の変更でもトーストを出す） */
let lastProblemKey = "";

function setNotif(patch: Partial<NotifStatus>) {
  useUiStore.getState().setNotif(patch);
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

async function syncOnce(gen: number): Promise<void> {
  // 打ち切られた（世代が進んだ）同期は、次のプラグイン呼び出しの後で止める（古い計画を予約しない）
  const alive = () => {
    if (gen !== generation) throw new SyncAborted();
  };
  try {
    await N.ensureChannel();
    alive();
    // 音の名前は端末の音声ファイルを調べるので数秒かかることがある（Java 側は別スレッドで調べる）。
    // 予約を待たせないよう並べて走らせ、終わったときに別に書く（同期の終わりも待たせない）
    void N.getSound().then(
      (sound) => {
        if (gen === generation) setNotif({ sound });
      },
      () => undefined
    );
    const [permission, exactAlarm, channels] = await Promise.all([
      N.getDisplayPermission(),
      N.getExactAlarm(),
      N.channelsOff(),
    ]);
    alive();
    const status = {
      permission,
      exactAlarm,
      channelOff: channels.med,
      waterChannelOff: channels.water,
      lastError: null,
      timedOut: false,
    };
    if (permission !== "granted") {
      setNotif({ ...status, missingAlarms: 0 });
      return;
    }

    const { timings, medChecks, medCheckMinutes, intakes } = useAppStore.getState();
    const water = { enabled: useUiStore.getState().waterReminder, intakes };
    const now = new Date();
    const planned = planReminders({ timings, medChecks, medCheckMinutes, now, water });
    const { cancel, schedule } = diffSchedule(planned, await N.getScheduled());
    alive();
    // 同じ ID が両方に入る（中身が変わった）ことがあるので、取り消し → 予約の順
    await N.cancel(cancel);
    alive();
    // ボタンの組は通知を出すときに読まれるので、予約の前に登録する。
    // ボタンが付かなくても通知は出したいので、登録に失敗しても予約は続ける（次の同期でもう一度登録する）
    await N.ensureActionTypes(reminderActionTypes(schedule)).catch(() => undefined);
    alive();
    const exact = exactAlarm === "granted";
    await N.schedule(schedule, exact);
    alive();
    const missingAlarms = await verifySchedule(planned, exact, now.getTime(), alive);

    await N.removeDelivered(deliveredToClear(await N.getTriggered(), timings, medChecks, now, water));
    alive();

    setNotif({ ...status, missingAlarms });
  } catch (e) {
    if (e instanceof SyncAborted) return;
    setNotif({ lastError: errorText(e), timedOut: false });
  }
}

/**
 * 予約が Android に実際に入っているかを確かめる（docs/plans/10）。戻り値は、予約し直しても入らなかった数。
 * - プラグインの getScheduled() は保存している記録を返すだけで、強制停止などで Android が予約を消しても残る。
 *   そのため diffSchedule は「予約済み」と判断して予約し直さない。ここで Android 側を見て、無ければ予約し直す
 * - 確かめて入っていたものには印（verified）を付け、この起動のあいだは確かめ直さない。今の計画に無いものの印は外す
 * - すぐ（VERIFY_MARGIN_MS 以内に）出るものは確かめない（verifyTargets）
 */
async function verifySchedule(
  planned: PlannedReminder[],
  exact: boolean,
  nowMs: number,
  alive: () => void
): Promise<number> {
  const keys = new Set(planned.map(verifyKey));
  for (const k of verified) if (!keys.has(k)) verified.delete(k);
  const targets = verifyTargets(planned, verified, nowMs);
  if (targets.length === 0) return 0;

  let missing = new Set(await N.findMissingAlarms(targets.map((p) => p.id)));
  alive();
  if (missing.size > 0) {
    const redo = targets.filter((p) => missing.has(p.id));
    await N.ensureActionTypes(reminderActionTypes(redo)).catch(() => undefined);
    alive();
    // プラグインの schedule は同じ ID の古いアラームを取り消してから予約し直す
    await N.schedule(redo, exact);
    alive();
    missing = new Set(await N.findMissingAlarms(redo.map((p) => p.id)));
    alive();
  }
  for (const p of targets) if (!missing.has(p.id)) verified.add(verifyKey(p));
  return missing.size;
}

/** 1回分の同期を、SYNC_TIMEOUT_MS で打ち切って回す */
async function runOnce(): Promise<void> {
  if (resetVerified) {
    verified.clear();
    resetVerified = false;
  }
  const gen = ++generation;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => resolve("timeout"), SYNC_TIMEOUT_MS);
  });
  const result = await Promise.race([syncOnce(gen).then(() => "done" as const), timeout]);
  clearTimeout(timer);
  if (result === "timeout") {
    // 返事をしないプラグイン呼び出しがある。世代を進めて元の処理を捨て、以降の同期を止めない
    generation++;
    setNotif({ timedOut: true });
  }
}

/**
 * 同期が終わったあと、警告（reminderProblems）をトーストで知らせる。
 * - manual（「予約を やりなおす」）: 警告が無くても結果を返す
 * - それ以外は、通知を使う設定があり警告があるときだけ。open（開いた・戻った）なら毎回、change なら警告が変わったときだけ
 */
function reportProblems(reason: SyncReason) {
  try {
    const ui = useUiStore.getState();
    const problems = reminderProblems({ ...ui.notif, waterReminder: ui.waterReminder });
    const key = problems.map((p) => p.kind).join(",");
    const changed = key !== lastProblemKey;
    lastProblemKey = key;
    const warn = () => {
      const { title, ...fix } = reminderProblemToast(problems[0]);
      whenVisible(() => useUiStore.getState().showWarnToast(title, fix, TOAST_REMINDER_PROBLEM_MS));
    };
    if (reason === "manual") {
      if (problems.length > 0) warn();
      else whenVisible(() => useUiStore.getState().showToast(RETRY_OK_TOAST));
      return;
    }
    if (problems.length === 0 || !usesReminders(useAppStore.getState().timings, ui.waterReminder)) return;
    if (reason === "open" || changed) warn();
  } catch {
    // トーストが出せなくても同期は続ける
  }
}

let running: Promise<void> | null = null;
let again = false;
/** 走っている間に頼まれた同期のきっかけ（いちばん強いもの） */
let pendingReason: SyncReason = "change";

/**
 * 同期を頼む。走っていれば終わったあとにもう1回回す。戻り値は今回の同期（後続を含む）の完了。
 * 全部終わったら、回した中でいちばん強いきっかけで警告を知らせる
 */
export function requestSync(reason: SyncReason = "change"): Promise<void> {
  if (REASON_RANK[reason] > REASON_RANK[pendingReason]) pendingReason = reason;
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    let reported: SyncReason = "change";
    try {
      do {
        again = false;
        if (REASON_RANK[pendingReason] > REASON_RANK[reported]) reported = pendingReason;
        pendingReason = "change";
        await runOnce();
      } while (again);
      reportProblems(reported);
    } finally {
      running = null;
    }
  })();
  return running;
}

/** 通知の欄の「予約を やりなおす」: 確認済みの印を全部外して、予約と確かめをやり直す。結果はトーストで返す */
export async function retryReminderCheck(): Promise<void> {
  resetVerified = true;
  await requestSync("manual");
}

/** 通知の許可を求めてから同期する（状態パネルの「通知を許可する」） */
export async function requestPermissionAndSync(): Promise<void> {
  try {
    markAsked();
    await N.requestDisplayPermission();
  } catch (e) {
    setNotif({ lastError: errorText(e) });
  }
  await requestSync();
}

function markAsked() {
  try {
    window.localStorage.setItem(ASKED_KEY, "1");
  } catch {
    // 保存できなくても困らない（次も聞くだけ）
  }
}

function alreadyAsked(): boolean {
  try {
    return window.localStorage.getItem(ASKED_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * 初めて通知を「なし」以外にしたとき・水分のおしらせがオンで水を記録したときだけ許可ダイアログを出す。
 * 一度聞いたら（許可・拒否どちらでも。おくすり・水分を合わせて1回）もう自動では聞かない。あとは状態パネルのボタンから
 */
export async function requestPermissionOnce(): Promise<void> {
  try {
    if (alreadyAsked() || (await N.getDisplayPermission()) !== "prompt") return;
  } catch (e) {
    setNotif({ lastError: errorText(e) });
    return;
  }
  await requestPermissionAndSync();
}

/** テスト通知（5秒後）。未許可ならまず許可を求め、許可されなければ出さない */
export async function sendTestNotification(): Promise<boolean> {
  try {
    await N.ensureChannel();
    let permission = await N.getDisplayPermission();
    if (permission === "prompt") {
      markAsked();
      permission = await N.requestDisplayPermission();
    }
    if (permission !== "granted") {
      await requestSync();
      return false;
    }
    await N.sendTest((await N.getExactAlarm()) === "granted");
    return true;
  } catch (e) {
    setNotif({ lastError: errorText(e) });
    return false;
  }
}

/** 通知の設定画面を開く。チャンネルを渡すとその音・表示の設定、無ければアプリの通知設定 */
export async function openNotificationSettings(channel: boolean): Promise<void> {
  try {
    if (channel) await N.ensureChannel();
    await N.openSettings(channel ? N.CHANNEL_ID : undefined);
  } catch (e) {
    setNotif({ lastError: errorText(e) });
  }
}

/**
 * 通知のボタンで記録したときのトースト。押した直後はまだアプリが裏にあり、画面が出るまで1〜2秒かかる。
 * そのまま出すと見えないうちに消える（エミュレーターで確認）ので、画面が見えてから出す。
 * visible になってからも描画が始まるまで間があるので、さらに描画のフレームを2回待つ
 * （requestAnimationFrame は描いていない間は呼ばれない）
 */
function toastWhenVisible(msg: string) {
  whenVisible(() => useUiStore.getState().showToast(msg, undefined, TOAST_NOTIFICATION_MS));
}

/** 画面が見えて描画が始まってから fn を呼ぶ（toastWhenVisible の中身。警告のトーストも使う） */
function whenVisible(fn: () => void) {
  const show = () => requestAnimationFrame(() => requestAnimationFrame(fn));
  if (document.visibilityState === "visible") {
    show();
    return;
  }
  const onVisible = () => {
    if (document.visibilityState !== "visible") return;
    document.removeEventListener("visibilitychange", onVisible);
    show();
  };
  document.addEventListener("visibilitychange", onVisible);
}

/**
 * 通知の「8:00 に のんだ」「いま のんだ」: その記録日・タイミングを のんだ にする。
 * - 8:00 に のんだ: 飲む時刻（通知の extra）の時・分
 * - いま のんだ: アプリの「のんだ！」を通知から開いて押したのと同じ（時 = 今の時、分 = 今日なら今の分・昨日の分なら 0）
 * アプリのボタンは切り替えなので、もう のんだ なら何もしない（押し直しで外れない・時刻も変えない）。
 * タイミングがマスタから消えていた・未来の記録日なら記録しない（画面だけ開く）
 */
function checkMedFromNotification(date: RecordDate, timing: string, time: MedCheckTime, now: Date) {
  const app = useAppStore.getState();
  if (date > getRecordDate(now) || !app.timings.some((t) => t.name === timing)) return;
  if (hasCheck(app.medChecks[date] ?? {}, timing)) {
    toastWhenVisible(medAlreadyCheckedToastText(timing));
    return;
  }
  const hour = time === "now" ? now.getHours() : time.hour;
  const minute = time === "now" ? targetMinute(date, hour, now) : time.minute;
  app.toggleMedCheck(date, timing, hour, minute);
  toastWhenVisible(medCheckToastText(timing, hour, minute));
  // アプリの「のんだ！」と同じく猫のカードを出す（画面が見えてから。見えない間に動き終わらないように）
  whenVisible(() => useUiStore.getState().startPetMed());
}

/**
 * 通知やそのボタンを押したとき（何をするかは resolveTap が決める）。
 * - 「8:00 に のんだ」「いま のんだ」: その記録日のおくすりタブを開き、のんだ にする
 * - 「+◯ml」: 今日の「飲水量/尿量」タブを開き、今の時刻に水を記録する（ホームのボタンと同じ記録・トースト）
 * - 通知そのもの: おくすりはその記録日のおくすりタブ、水分は今日の「飲水量/尿量」タブを開く
 * リスナーは NativeBridge（ハイドレーション後に描画）から付くので、ここで記録を書いても読み込み前の状態に上書きされない
 */
function handleTap(extra: unknown, actionId: string | undefined) {
  const action = resolveTap(extra, actionId);
  const now = new Date();
  const ui = useUiStore.getState();
  switch (action.type) {
    case "check-med":
      ui.openMedsFromNotification(action.date, now);
      checkMedFromNotification(action.date, action.timing, action.time, now);
      break;
    case "add-water": {
      ui.openHomeFromNotification(now);
      const hour = now.getHours();
      const minute = now.getMinutes();
      useAppStore.getState().addIntake("water", action.ml, getRecordDate(now), hour, minute);
      toastWhenVisible(intakeToastText("water", action.ml, hour, minute));
      // ホームの＋ボタンと同じく猫が ごくごく飲む
      whenVisible(() => useUiStore.getState().startPetDrink());
      break;
    }
    case "open-home":
      ui.openHomeFromNotification(now);
      break;
    case "open-meds":
      ui.openMedsFromNotification(action.date, now);
      break;
  }
  // すでに同じタブを開いていたときは AppShell の「タブが変わったら上へ」が働かないので、ここでも戻す
  window.scrollTo(0, 0);
}

/** 水の記録が1件足されたか（addIntake は末尾に足す。復元など、まとめて入れ替わったときは数えない） */
function addedWater(next: IntakeRecord[], prev: IntakeRecord[]): boolean {
  return next.length === prev.length + 1 && next.at(-2) === prev.at(-1) && next.at(-1)?.kind === "water";
}

/**
 * 同期の仕組みを動かす（NativeBridge がマウント時に呼ぶ）。戻り値は停止。
 * - 起動直後に1回（open: 警告があればトースト）
 * - 記録（タイミング・チェック・チェックした分・飲水と尿量）が変わったら、DEBOUNCE_MS 待ってから
 * - 「水分のおしらせ」を切り替えたら・「今日」が変わったら（開いたまま0時を越えた）
 * - アプリが前面に戻ったら（open。設定画面で許可を変えて戻ってきた、を含む）
 * - 通知やそのボタン（「8:00 に のんだ」「いま のんだ」「+◯ml」）を押したら、記録して画面を開く（handleTap）
 */
export async function startReminderSync(): Promise<() => void> {
  const offs: Array<() => void> = [];

  let timer: ReturnType<typeof setTimeout> | undefined;
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void requestSync(), DEBOUNCE_MS);
  };
  offs.push(() => clearTimeout(timer));

  offs.push(
    useAppStore.subscribe((s, prev) => {
      if (
        s.timings !== prev.timings ||
        s.medChecks !== prev.medChecks ||
        s.medCheckMinutes !== prev.medCheckMinutes ||
        s.intakes !== prev.intakes
      ) {
        later();
      }
      if (useUiStore.getState().waterReminder && addedWater(s.intakes, prev.intakes)) {
        void requestPermissionOnce();
      }
    })
  );
  offs.push(
    useUiStore.subscribe((s, prev) => {
      if (s.todayKey !== prev.todayKey || s.waterReminder !== prev.waterReminder) later();
    })
  );

  try {
    const { App } = await import("@capacitor/app");
    const resume = await App.addListener("resume", () => void requestSync("open"));
    offs.push(() => void resume.remove());
  } catch {
    // 前面に戻ったときの同期が無くても、記録を変えれば同期する
  }

  try {
    offs.push(
      await N.onTap(handleTap)
    );
  } catch {
    // タップで開けなくてもアプリは起動する（ホームが出るだけ）
  }

  void requestSync("open");
  return () => offs.forEach((off) => off());
}
