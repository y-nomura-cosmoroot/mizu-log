"use client";

import { useState } from "react";
import { showAndroidUi } from "@/native/buildTarget";
import BackupPanel from "./BackupPanel";
import ReminderStatusPanel from "./ReminderStatusPanel";
import styles from "./SettingsTab.module.css";

/**
 * せっていタブ（ボトムナビの右端）。日付・時間と関係のない設定をまとめる。
 * - 通知パネル: Android 版だけ（Web では dev/E2E のフラグがあるときだけ）
 * - きろくのバックアップと復元: Web 版・Android 版の両方
 */
export default function SettingsTab() {
  // AppShell のハイドレーション後に描画されるので、初回描画で localStorage を読んでよい
  const [androidUi] = useState(showAndroidUi);

  return (
    <div data-testid="settings-tab" className={styles.tab}>
      {androidUi && <ReminderStatusPanel />}
      <BackupPanel />
    </div>
  );
}
