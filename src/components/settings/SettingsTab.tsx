"use client";

import { useState } from "react";
import { APP_VERSION, showAndroidUi } from "@/native/buildTarget";
import BackupPanel from "./BackupPanel";
import HealthConnectPanel from "./HealthConnectPanel";
import ReminderStatusPanel from "./ReminderStatusPanel";
import styles from "./SettingsTab.module.css";

/**
 * せっていタブ（ボトムナビの右端）。日付・時間と関係のない設定をまとめる。
 * - 通知パネル・ヘルスコネクト: Android 版だけ（Web では dev/E2E のフラグがあるときだけ）
 * - きろくのバックアップと復元: Web 版・Android 版の両方
 * - いちばん下にアプリのバージョン: Android 版だけ（Web 版には版が無い）。入っている APK の版を確かめるため
 */
export default function SettingsTab() {
  // AppShell のハイドレーション後に描画されるので、初回描画で localStorage を読んでよい
  const [androidUi] = useState(showAndroidUi);

  return (
    <div data-testid="settings-tab" className={styles.tab}>
      {androidUi && <ReminderStatusPanel />}
      {androidUi && <HealthConnectPanel />}
      <BackupPanel />
      {androidUi && APP_VERSION && (
        <p data-testid="app-version" className={styles.version}>
          バージョン {APP_VERSION}
        </p>
      )}
    </div>
  );
}
