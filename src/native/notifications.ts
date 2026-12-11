/**
 * 通知プラグイン（@capacitor/local-notifications）と、アプリ内の NotificationSettings プラグイン
 * （android/app/src/main/java/jp/ynomura/mizulog/NotificationSettingsPlugin.java）の薄い包み。
 * Android ビルドでだけ動的 import される（Web ビルドでは読み込まれない）。
 *
 * プラグイン 8.3 の注意:
 * - getPending() は表示済みの通知も返す。予約中/表示済みは getAll({ state }) で分けて取る
 *   （SCHEDULED = これから出る / TRIGGERED = 時刻を過ぎた。どちらも extra 付きで返る）
 * - schedule() は、通知が未許可だと勝手に許可ダイアログを出し、正確なアラームが使えないと
 *   設定画面を開く。予約の前に許可を確かめ、正確なアラームが使えなければ isExactNotification: false にする
 */
import { registerPlugin } from "@capacitor/core";
import { LocalNotifications, type LocalNotificationSchema } from "@capacitor/local-notifications";
import { TEST_NOTIFICATION_ID, type NotificationLike, type PlannedReminder } from "@/lib/reminders";
import type { NotifSound, NotifStatus } from "@/stores/useUiStore";

/**
 * 通知チャンネル。重要度・音・バイブなどは最初に作ったときだけ効き、あとは利用者しか変えられない
 * （アプリから変えるには id を変えるしかない）。2種類の通知（時間です / まだです）を1つにまとめる。
 * 音は指定しない = 端末の標準の通知音（プラグインの説明には「無音になる」とあるが、実際は
 * setSound を呼ばないだけなので Android の既定の通知音になる。エミュレーターで確認済み）
 */
export const CHANNEL_ID = "med-reminder";
/** 通知欄・ステータスバーの小さいアイコン（白抜き。scripts/generate-app-logo.mjs が作る） */
const SMALL_ICON = "ic_stat_mizulog";
/** 小さいアイコンの色（ロゴの青。globals.css の --c-primary-500 と同じ） */
const ICON_COLOR = "#2b8fd6";

interface NotificationSettingsPlugin {
  /** channelId を渡すとそのチャンネルの設定画面、無ければアプリの通知設定画面を開く */
  open(options: { channelId?: string }): Promise<void>;
  /** チャンネルでいま鳴る音（NotificationSettingsPlugin.java の getSound） */
  getSound(options: { channelId: string }): Promise<{
    exists: boolean;
    silent?: boolean;
    isDefault?: boolean;
    title?: string | null;
  }>;
}

const NotificationSettings = registerPlugin<NotificationSettingsPlugin>("NotificationSettings");

let channelReady = false;

/** チャンネルを作る（アプリの起動ごとに1回。既にあれば端末は名前と説明だけ更新する） */
export async function ensureChannel(): Promise<void> {
  if (channelReady) return;
  await LocalNotifications.createChannel({
    id: CHANNEL_ID,
    name: "おくすりの通知",
    description: "おくすりの時間と、のみ忘れのおしらせ",
    importance: 4, // 高: 音が鳴り、画面の上に出る
    visibility: 1, // ロック画面にも出す（文言に薬の名前は入れていない）
    vibration: true,
    lights: true,
    lightColor: ICON_COLOR,
  });
  channelReady = true;
}

type Permission = NotifStatus["permission"];

function toPermission(state: string): Permission {
  if (state === "granted") return "granted";
  if (state === "denied") return "denied";
  return "prompt"; // prompt / prompt-with-rationale
}

export async function getDisplayPermission(): Promise<Permission> {
  const { display } = await LocalNotifications.checkPermissions();
  return toPermission(display);
}

/** 通知の許可を求める（Android 13 以降はダイアログ。2回拒否されると出なくなり denied のまま） */
export async function requestDisplayPermission(): Promise<Permission> {
  const { display } = await LocalNotifications.requestPermissions();
  return toPermission(display);
}

export async function getExactAlarm(): Promise<NotifStatus["exactAlarm"]> {
  const { exact_alarm } = await LocalNotifications.checkExactNotificationSetting();
  return exact_alarm === "granted" ? "granted" : "denied";
}

/** 「おくすりの通知」でいま鳴る音。チャンネルが無い・読めないときは null */
export async function getSound(): Promise<NotifSound | null> {
  try {
    const r = await NotificationSettings.getSound({ channelId: CHANNEL_ID });
    if (!r.exists) return null;
    return { silent: r.silent === true, isDefault: r.isDefault === true, title: r.title ?? null };
  } catch {
    return null;
  }
}

/** 「おくすりの通知」チャンネルが端末の設定でオフ（重要度 0）にされているか */
export async function isChannelOff(): Promise<boolean> {
  const { channels } = await LocalNotifications.listChannels();
  const ch = channels.find((c) => c.id === CHANNEL_ID);
  return ch != null && ch.importance === 0;
}

function asLike(list: LocalNotificationSchema[]): NotificationLike[] {
  return list.map((n) => ({ id: n.id, extra: n.extra }));
}

/** これから出る通知（自分の分かどうかの判定は呼び出し側の readExtra で行う） */
export async function getScheduled(): Promise<NotificationLike[]> {
  const { notifications } = await LocalNotifications.getAll({ state: "SCHEDULED" });
  return asLike(notifications);
}

/** 時刻を過ぎた通知（通知欄に出ている・出ていたもの。タップかスワイプで消えるまで残る） */
export async function getTriggered(): Promise<NotificationLike[]> {
  const { notifications } = await LocalNotifications.getAll({ state: "TRIGGERED" });
  return asLike(notifications);
}

export async function cancel(ids: number[]): Promise<void> {
  if (ids.length === 0) return;
  await LocalNotifications.cancel({ notifications: ids.map((id) => ({ id })) });
}

/** 通知欄から消す（プラグインの保存領域からも消える） */
export async function removeDelivered(ids: number[]): Promise<void> {
  if (ids.length === 0) return;
  await LocalNotifications.removeDeliveredNotificationsById({ ids });
}

function common(exact: boolean) {
  return {
    channelId: CHANNEL_ID,
    smallIcon: SMALL_ICON,
    iconColor: ICON_COLOR,
    autoCancel: true,
    isExactNotification: exact,
  };
}

export async function schedule(list: PlannedReminder[], exact: boolean): Promise<void> {
  if (list.length === 0) return;
  await LocalNotifications.schedule({
    notifications: list.map((p) => ({
      id: p.id,
      title: p.title,
      body: p.body,
      // 省電力（Doze）中でも出す。ただし Doze 中は同じアプリで9分に1回まで
      schedule: { at: new Date(p.at), allowWhileIdle: true },
      extra: p.extra,
      ...common(exact),
    })),
  });
}

/** テスト通知（5秒後）。extra に自分の印を付けないので、予約の差分計算では触らない */
export async function sendTest(exact: boolean): Promise<void> {
  await LocalNotifications.schedule({
    notifications: [
      {
        id: TEST_NOTIFICATION_ID,
        title: "テスト通知です",
        body: "おくすりの時間に、この音と表示で おしらせします",
        schedule: { at: new Date(Date.now() + 5000), allowWhileIdle: true },
        extra: { src: "mizu-log-test" },
        ...common(exact),
      },
    ],
  });
}

/** 通知をタップしたとき。extra をそのまま渡す（テスト通知・読めない通知は呼び出し側で扱う） */
export async function onTap(handler: (extra: unknown) => void): Promise<() => void> {
  const h = await LocalNotifications.addListener("localNotificationActionPerformed", (a) => {
    handler(a.notification?.extra);
  });
  return () => void h.remove();
}

/** channelId あり: チャンネルの設定画面（音・バイブ・ロック画面の表示を変えられる）。なし: アプリの通知設定 */
export async function openSettings(channelId?: string): Promise<void> {
  await NotificationSettings.open(channelId ? { channelId } : {});
}
