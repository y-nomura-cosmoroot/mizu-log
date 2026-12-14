"use client";

import { WATER_QUIET_END_HOUR, WATER_QUIET_START_HOUR, WATER_REMINDER_MINUTES } from "@/lib/constants";
import { RETRY_BUTTON_LABEL, reminderProblems, type ReminderFixAction } from "@/lib/reminderCheck";
import { IS_ANDROID_BUILD } from "@/native/buildTarget";
import {
  openNotificationSettings,
  requestNotificationPermission,
  retryReminderCheck,
  sendTestNotification,
} from "@/native/notifClient";
import { useUiStore, type NotifSound, type NotifStatus } from "@/stores/useUiStore";
import settingsStyles from "./settings.module.css";
import styles from "./ReminderStatusPanel.module.css";

const PERMISSION_LABEL: Record<NotifStatus["permission"], string> = {
  granted: "✅ 許可されています",
  prompt: "まだ 許可されていません",
  denied: "⚠️ 許可されていません",
  unknown: "—",
};

/** 通知の音の表示。標準の音は実際に鳴る音の名前を添える（例「標準（Chime）」） */
function soundLabel(sound: NotifSound | null): string {
  if (!sound) return "—";
  if (sound.silent) return "🔇 鳴りません";
  if (sound.isDefault) return sound.title ? `標準（${sound.title}）` : "標準の通知音";
  return sound.title ?? "設定した音";
}

/**
 * 通知の状態パネル（Android 版の「せってい」タブの先頭に出す）。
 * 通知の許可・いま鳴る通知の音・テスト通知・通知の音の設定と、「水分のおしらせ」のスイッチをまとめて見せる。
 * 警告（許可・チャンネル・時刻のずれ・予約できていない など）は reminderProblems の文言と直し方を、許可の行の下にまとめて出す
 * （トーストと同じ文言。直し方のボタンはこの欄にある。docs/plans/10）。
 * アプリのバージョンは出さない（使う人には不要。確認は 設定 ＞ アプリ ＞ みずログ で）。
 * 予約している件数は出さない（使う人が意識しなくてよいもの。確認は adb shell dumpsys alarm で）。
 * Web（dev/E2E のフラグ表示）では状態が取れないので、注記を出してボタンを押せなくする
 * （水分のスイッチは押せる。保存だけで、通知は出ない）
 */
export default function ReminderStatusPanel() {
  const notif = useUiStore((s) => s.notif);
  const showToast = useUiStore((s) => s.showToast);
  const waterReminder = useUiStore((s) => s.waterReminder);
  const setWaterReminder = useUiStore((s) => s.setWaterReminder);
  const off = !IS_ANDROID_BUILD;
  const { permission } = notif;
  const problems = reminderProblems({ ...notif, waterReminder });
  // 直し方で案内しているボタンは、そのときだけ出す（「通知を許可する」は今までどおり未許可・未確認なら出す）
  const needs = (action: ReminderFixAction) => problems.some((p) => p.action === action);

  const test = async () => {
    const ok = await sendTestNotification();
    showToast(ok ? "5秒後に テスト通知が でます" : "通知が 許可されていません");
  };

  return (
    <div data-testid="notif-panel" className={`panel ${styles.root}`}>
      <div className={settingsStyles.sectionLabel}>通知</div>
      {off && (
        <p data-testid="notif-web-note" className={styles.note}>
          Web では 通知は でません（Android アプリだけ）
        </p>
      )}

      <div className={styles.line}>
        <span className={styles.label}>通知の許可</span>
        <b data-testid="notif-permission" data-state={permission} className={styles.permission}>
          {PERMISSION_LABEL[permission]}
        </b>
      </div>
      {problems.length > 0 && (
        <ul data-testid="notif-problems" className={styles.problems}>
          {problems.map((p) => (
            <li key={p.kind} data-testid="notif-problem" data-kind={p.kind} className={styles.warn}>
              <span className={styles.problemTitle}>⚠️ {p.title}</span>
              <span className={styles.problemFix}>{p.fix}</span>
            </li>
          ))}
        </ul>
      )}

      <div className={styles.line}>
        <span className={styles.label}>通知の音</span>
        <b
          data-testid="notif-sound-name"
          data-silent={notif.sound?.silent === true}
          className={styles.soundName}
        >
          {soundLabel(notif.sound)}
        </b>
      </div>

      <div className={styles.buttons}>
        {needs("retry") && (
          <button
            data-testid="notif-retry"
            disabled={off}
            onClick={() => void retryReminderCheck()}
            className={styles.primaryBtn}
          >
            {RETRY_BUTTON_LABEL}
          </button>
        )}
        {(permission === "prompt" || permission === "unknown") && (
          <button
            data-testid="notif-request"
            disabled={off}
            onClick={() => void requestNotificationPermission()}
            className={styles.primaryBtn}
          >
            通知を許可する
          </button>
        )}
        {needs("open-app-settings") && (
          <button
            data-testid="notif-open-settings"
            disabled={off}
            onClick={() => void openNotificationSettings(false)}
            className={styles.primaryBtn}
          >
            通知の設定をひらく
          </button>
        )}
        <button data-testid="notif-test" disabled={off} onClick={() => void test()} className={styles.softBtn}>
          テスト通知（5秒後）
        </button>
        <button
          data-testid="notif-sound"
          disabled={off}
          onClick={() => void openNotificationSettings(true)}
          className={styles.softBtn}
        >
          通知の音を変える
        </button>
      </div>

      <div className={styles.water}>
        <button
          data-testid="water-reminder-toggle"
          role="switch"
          aria-checked={waterReminder}
          data-on={waterReminder}
          onClick={() => setWaterReminder(!waterReminder)}
          className={settingsStyles.toggle}
        >
          <span className={settingsStyles.toggleLabel}>水分のおしらせ</span>
          <span className={settingsStyles.switchTrack}>
            <span className={settingsStyles.switchKnob} />
          </span>
        </button>
        <p className={styles.note}>
          最後に水分を とってから {WATER_REMINDER_MINUTES / 60}時間たったら おしらせします
          <span className={styles.keep}>
            （{WATER_QUIET_START_HOUR}時〜{WATER_QUIET_END_HOUR}時は 出しません）
          </span>
        </p>
      </div>

    </div>
  );
}
