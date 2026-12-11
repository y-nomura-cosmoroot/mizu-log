/**
 * 飲み忘れ通知の予約を、今の記録に合わせて作り直す（Android ビルドでだけ動的 import される）。
 *
 * 流れ（syncOnce）: 許可を確かめる → planReminders で「出すべき通知」を計算 → 予約中との差分だけ
 * 取り消し・予約（diffSchedule）→ 要らなくなった表示済みの通知を消す（deliveredToClear）→ 状態を
 * useUiStore.notif に書く。宣言的に作り直すので、チェック・マスタ変更・日付の変化のどれでも同じ経路。
 *
 * - 同期は同時に1つだけ。走っている間に頼まれたら、終わったあとにもう1回だけ回す
 * - 例外はここで全部受け止めて notif.lastError に書く（記録の操作は止めない）
 * - 通知が未許可なら予約しない（プラグインが勝手に許可ダイアログを出すため）
 */
import { deliveredToClear, diffSchedule, planReminders, readExtra } from "@/lib/reminders";
import { useAppStore } from "@/stores/useAppStore";
import { useUiStore, type NotifStatus } from "@/stores/useUiStore";
import * as N from "./notifications";

/** 記録が変わってから同期するまで待つ時間（連打・続けての入力をまとめる） */
const DEBOUNCE_MS = 500;
/** 最初の自動の許可ダイアログを出したかの印（2回目以降は状態パネルのボタンからだけ聞く） */
const ASKED_KEY = "mizu-log.notifAsked";

function setNotif(patch: Partial<NotifStatus>) {
  useUiStore.getState().setNotif(patch);
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

async function syncOnce(): Promise<void> {
  try {
    await N.ensureChannel();
    // 音の名前は端末の音声ファイルを調べるので数秒かかることがある（Java 側は別スレッドで調べる）。
    // 予約を待たせないよう並べて走らせ、最後に受け取る
    const soundP = N.getSound();
    const [permission, exactAlarm, channelOff] = await Promise.all([
      N.getDisplayPermission(),
      N.getExactAlarm(),
      N.isChannelOff(),
    ]);
    if (permission !== "granted") {
      setNotif({ permission, exactAlarm, channelOff, sound: await soundP, lastError: null });
      return;
    }

    const { timings, medChecks, medCheckMinutes } = useAppStore.getState();
    const now = new Date();
    const planned = planReminders({ timings, medChecks, medCheckMinutes, now });
    const { cancel, schedule } = diffSchedule(planned, await N.getScheduled());
    // 同じ ID が両方に入る（中身が変わった）ことがあるので、取り消し → 予約の順
    await N.cancel(cancel);
    await N.schedule(schedule, exactAlarm === "granted");

    await N.removeDelivered(deliveredToClear(await N.getTriggered(), timings, medChecks, now));

    setNotif({ permission, exactAlarm, channelOff, sound: await soundP, lastError: null });
  } catch (e) {
    setNotif({ lastError: errorText(e) });
  }
}

let running: Promise<void> | null = null;
let again = false;

/** 同期を頼む。走っていれば終わったあとにもう1回回す。戻り値は今回の同期（後続を含む）の完了 */
export function requestSync(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    try {
      do {
        again = false;
        await syncOnce();
      } while (again);
    } finally {
      running = null;
    }
  })();
  return running;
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
 * 初めて通知を「なし」以外にしたときだけ許可ダイアログを出す。
 * 一度聞いたら（許可・拒否どちらでも）もう自動では聞かない。あとは状態パネルのボタンから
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
 * 同期の仕組みを動かす（NativeBridge がマウント時に呼ぶ）。戻り値は停止。
 * - 起動直後に1回
 * - 記録（タイミング・チェック・チェックした分）が変わったら、DEBOUNCE_MS 待ってから
 * - 「今日」が変わったら（開いたまま0時を越えた）
 * - アプリが前面に戻ったら（設定画面で許可を変えて戻ってきた、を含む）
 * - 通知をタップしたら、その記録日のおくすりタブを開く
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
        s.medCheckMinutes !== prev.medCheckMinutes
      ) {
        later();
      }
    })
  );
  offs.push(
    useUiStore.subscribe((s, prev) => {
      if (s.todayKey !== prev.todayKey) later();
    })
  );

  try {
    const { App } = await import("@capacitor/app");
    const resume = await App.addListener("resume", () => void requestSync());
    offs.push(() => void resume.remove());
  } catch {
    // 前面に戻ったときの同期が無くても、記録を変えれば同期する
  }

  try {
    offs.push(
      await N.onTap((extra) => {
        const e = readExtra(extra);
        const now = new Date();
        useUiStore.getState().openMedsFromNotification(e ? e.recordDate : "", now);
      })
    );
  } catch {
    // タップで開けなくてもアプリは起動する（ホームが出るだけ）
  }

  void requestSync();
  return () => offs.forEach((off) => off());
}
