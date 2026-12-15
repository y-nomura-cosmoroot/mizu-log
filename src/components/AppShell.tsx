"use client";

import { useEffect, useLayoutEffect } from "react";
import { IS_ANDROID_BUILD, SHOW_CAMERA_OCR } from "@/native/buildTarget";
import { startHealth } from "@/native/healthClient";
import { useAppStore } from "@/stores/useAppStore";
import { useUiStore } from "@/stores/useUiStore";
import Header from "./Header";
import BottomNav from "./BottomNav";
import Toast from "./Toast";
import HomeTab from "./home/HomeTab";
import InputTab from "./input/InputTab";
import MedsTab from "./meds/MedsTab";
import HistoryTab from "./history/HistoryTab";
import SettingsTab from "./settings/SettingsTab";
import EditSheet from "./sheets/EditSheet";
import CameraAddMedicineSheet from "./sheets/CameraAddMedicineSheet";
import DrugNameDatalist from "./meds/DrugNameDatalist";
import NativeBridge from "./NativeBridge";
import MedCelebration from "./pet/MedCelebration";
import styles from "./AppShell.module.css";

/** 日付跨ぎの再計算間隔 */
const DAY_SYNC_INTERVAL_MS = 60_000;

export default function AppShell() {
  const ready = useUiStore((s) => s.ready);
  const tab = useUiStore((s) => s.tab);
  const init = useUiStore((s) => s.init);
  const syncDay = useUiStore((s) => s.syncDay);
  const hasHydrated = useAppStore((s) => s.hasHydrated);

  useEffect(() => {
    init(new Date());
    // せっていで「ヘルスコネクトの値も見る」がオンなら許可を確かめる（Android 版と dev/E2E のフラグ表示だけ）
    void startHealth();
  }, [init]);

  // 記録日=暦日なので、開いたまま0時を跨いだ端末が前日に記録し続けないよう
  // 表示復帰時と1分ごとに「今日」を再計算する
  useEffect(() => {
    const tick = () => syncDay(new Date());
    const onVisible = () => {
      if (document.visibilityState === "visible") tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    const id = setInterval(tick, DAY_SYNC_INTERVAL_MS);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      clearInterval(id);
    };
  }, [syncDay]);

  // タブを切り替えたら一番上から見せる。前のタブで下まで動かした位置が残ると、
  // ホームの猫と吹き出しが上に隠れる。描いた後・画面に出る前に戻す（一瞬ずれて見えないように）
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [tab]);

  return (
    <div className={styles.shell}>
      {ready && hasHydrated && (
        <>
          <Header />
          {tab === "home" && <HomeTab />}
          {tab === "input" && <InputTab />}
          {tab === "meds" && <MedsTab />}
          {tab === "history" && <HistoryTab />}
          {tab === "settings" && <SettingsTab />}
          <EditSheet />
          {SHOW_CAMERA_OCR && <CameraAddMedicineSheet />}
          <DrugNameDatalist />
          <MedCelebration />
          <Toast />
          <BottomNav />
          {/* 戻るボタン・前面復帰（P5 で通知の同期も）。Android ビルドでだけ置く */}
          {IS_ANDROID_BUILD && <NativeBridge />}
        </>
      )}
    </div>
  );
}
