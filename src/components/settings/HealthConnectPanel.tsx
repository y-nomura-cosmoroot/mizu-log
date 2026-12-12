"use client";

import { disableHealth, enableHealth, openHealthSettings } from "@/native/healthClient";
import { useUiStore, type HealthStatus } from "@/stores/useUiStore";
import settingsStyles from "./settings.module.css";
import styles from "./HealthConnectPanel.module.css";

const STATUS_LABEL: Record<Exclude<HealthStatus, "off">, string> = {
  checking: "確かめています…",
  ok: "✅ 許可されています",
  denied: "⚠️ 許可されていません",
  unavailable: "この端末では 使えません",
  error: "⚠️ 確かめられませんでした",
};

/**
 * ヘルスコネクトのパネル（Android 版の「せってい」タブ。通知パネルとバックアップの間）。
 * 「ヘルスコネクトの値も見る」をオンにすると許可を求め、体温・血圧・脈拍・体重を
 * バイタル入力画面と りれき に 🔗 付きで出す（表示だけ。みずログの記録には保存しない）。
 * 1つも許可されなければオフに戻し、理由を出す
 */
export default function HealthConnectPanel() {
  const health = useUiStore((s) => s.health);
  const { enabled, status, history, lastError } = health;
  const busy = status === "checking";

  const toggle = () => {
    if (busy) return;
    if (enabled) disableHealth();
    else void enableHealth();
  };

  const canOpenSettings = enabled || status === "denied" || status === "unavailable";

  return (
    <div data-testid="health-panel" className={`panel ${styles.root}`}>
      <div className={settingsStyles.sectionLabel}>ヘルスコネクト</div>

      <button
        data-testid="health-toggle"
        role="switch"
        aria-checked={enabled}
        data-on={enabled}
        disabled={busy}
        onClick={toggle}
        className={settingsStyles.toggle}
      >
        <span className={settingsStyles.toggleLabel}>ヘルスコネクトの値も見る</span>
        <span className={settingsStyles.switchTrack}>
          <span className={settingsStyles.switchKnob} />
        </span>
      </button>

      <p className={styles.note}>
        体温・血圧・脈拍・体重を ヘルスコネクトから 読んで、バイタルと りれきに 🔗 を付けて 出します。
        みずログの きろくには 保存しません。
      </p>

      {status !== "off" && (
        <div className={styles.line}>
          <span className={styles.label}>読む許可</span>
          <b data-testid="health-status" data-state={status} className={styles.status}>
            {STATUS_LABEL[status]}
          </b>
        </div>
      )}
      {status === "denied" && (
        <p className={styles.warn}>ヘルスコネクトの 設定で、みずログに 読む許可を 出してください</p>
      )}
      {status === "unavailable" && (
        <p className={styles.warn}>
          ヘルスコネクトが 入っていないか、古いです。「ヘルスコネクトの設定をひらく」から 入れられます
        </p>
      )}
      {enabled && status === "ok" && history !== "granted" && (
        <p data-testid="health-history-note" className={styles.note}>
          30日より前の値は 読めません
          {history === "unavailable" ? "（この端末の ヘルスコネクトが 古いため）" : ""}
        </p>
      )}
      {enabled && status === "ok" && lastError && (
        <p data-testid="health-error" className={styles.warn}>
          ヘルスコネクトの値を 読めませんでした
        </p>
      )}

      {canOpenSettings && (
        <div className={styles.buttons}>
          <button
            data-testid="health-open-settings"
            onClick={() => void openHealthSettings()}
            className={styles.softBtn}
          >
            ヘルスコネクトの設定をひらく
          </button>
        </div>
      )}
    </div>
  );
}
