/**
 * 画面（コンポーネント）から通知の機能を呼ぶ窓口。Capacitor を静的に import しない。
 * Android ビルドでだけ reminderSync を動的 import して呼び、Web ビルド（dev/E2E のフラグ表示を含む）では何もしない
 */
import { IS_ANDROID_BUILD } from "./buildTarget";

const load = () => import("./reminderSync");

/** 初めて通知を「なし」以外にしたときに呼ぶ（一度聞いたら自動では聞かない） */
export async function requestNotificationPermissionOnce(): Promise<void> {
  if (!IS_ANDROID_BUILD) return;
  try {
    await (await load()).requestPermissionOnce();
  } catch {
    // 読み込めなくても記録の操作は続けられる
  }
}

/** 状態パネルの「通知を許可する」 */
export async function requestNotificationPermission(): Promise<void> {
  if (!IS_ANDROID_BUILD) return;
  try {
    await (await load()).requestPermissionAndSync();
  } catch {
    // 同上
  }
}

/** テスト通知（5秒後）。出せたら true */
export async function sendTestNotification(): Promise<boolean> {
  if (!IS_ANDROID_BUILD) return false;
  try {
    return await (await load()).sendTestNotification();
  } catch {
    return false;
  }
}

/** 通知の欄の「予約を やりなおす」（確認済みの印を外して予約と確かめをやり直す。結果はトースト） */
export async function retryReminderCheck(): Promise<void> {
  if (!IS_ANDROID_BUILD) return;
  try {
    await (await load()).retryReminderCheck();
  } catch {
    // 同上
  }
}

/** channel: true = 「おくすりの通知」の設定（音など）/ false = アプリの通知設定（許可のオン・オフ） */
export async function openNotificationSettings(channel: boolean): Promise<void> {
  if (!IS_ANDROID_BUILD) return;
  try {
    await (await load()).openNotificationSettings(channel);
  } catch {
    // 同上
  }
}
