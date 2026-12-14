"use client";

import { pad2 } from "@/lib/time";
import { useAppStore } from "@/stores/useAppStore";
import { useUiStore } from "@/stores/useUiStore";
import styles from "./Toast.module.css";

export default function Toast() {
  const toast = useUiStore((s) => s.toast);
  const showToast = useUiStore((s) => s.showToast);
  const setSelHour = useUiStore((s) => s.setSelHour);
  const tab = useUiStore((s) => s.tab);
  const setTab = useUiStore((s) => s.setTab);
  const hideToast = useUiStore((s) => s.hideToast);
  const retimeRecord = useAppStore((s) => s.retimeRecord);

  if (!toast) return null;
  const { msg, fix, warn } = toast;

  // おしらせの予約の警告（docs/plans/10）: 何が起きているか + 直し方の2行。直すボタンは せっていタブにあるので、そこへの近道を付ける。
  // せっていタブを開いているときは、近道も直し方の「せっていタブで」も出さない
  if (warn) {
    const onSettings = tab === "settings";
    return (
      <div data-testid="toast" data-kind="warn" className={`${styles.toast} ${styles.isWarn}`}>
        <span className={styles.body}>
          {msg}
          <span className={styles.warnFix}>{onSettings ? warn.fix : warn.fixFromOtherTabs}</span>
        </span>
        {!onSettings && (
          <button
            data-testid="toast-open-settings"
            onClick={() => {
              hideToast();
              setTab("settings");
            }}
            className={styles.warnBtn}
          >
            せっていを ひらく
          </button>
        )}
      </div>
    );
  }

  // 記録の時刻をなおすと同時に、ヘッダの「記録する時間」も現在時へ合わせる
  // （次の記録が同じズレ方をしないため）
  const fixTime = () => {
    if (!fix) return;
    retimeRecord(fix.kind, fix.id, fix.hour, fix.minute);
    setSelHour(fix.hour);
    showToast(`${fix.hour}:${pad2(fix.minute)} になおしました`);
  };

  return (
    <div data-testid="toast" className={`${styles.toast} ${fix ? styles.hasFix : ""}`}>
      {fix ? (
        <>
          <span className={styles.body}>
            {msg}
            <span className={styles.sub}>
              いまは {fix.hour}:{pad2(fix.minute)} です
            </span>
          </span>
          <button data-testid="toast-fix" onClick={fixTime} className={styles.fixBtn}>
            {fix.hour}時になおす
          </button>
        </>
      ) : (
        msg
      )}
    </div>
  );
}
