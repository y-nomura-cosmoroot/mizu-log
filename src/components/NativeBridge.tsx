"use client";

import { useEffect } from "react";

type Stop = () => void;

/** 動的 import した登録関数を呼び、アンマウント済みならすぐ解除する */
function start(load: () => Promise<Stop>, onStop: (stop: Stop) => void, isDisposed: () => boolean) {
  load()
    .then((stop) => {
      if (isDisposed()) stop();
      else onStop(stop);
    })
    .catch(() => {
      // 登録に失敗しても記録はできる（戻るボタンが既定の動きになる・通知が予約されないだけ）
    });
}

/**
 * Android アプリだけで置く、描画なしのコンポーネント（AppShell が IS_ANDROID_BUILD のときだけ描画）。
 * Capacitor のプラグインは中で動的 import する（Web ビルドに Capacitor を載せないため）。
 * - 戻るボタン・前面復帰（native/appListeners）
 * - 飲み忘れ通知の予約の同期と、通知のタップ（native/reminderSync）
 */
export default function NativeBridge() {
  useEffect(() => {
    const stops: Stop[] = [];
    let disposed = false;
    const isDisposed = () => disposed;
    const keep = (stop: Stop) => stops.push(stop);
    start(() => import("@/native/appListeners").then((m) => m.registerAppListeners()), keep, isDisposed);
    start(() => import("@/native/reminderSync").then((m) => m.startReminderSync()), keep, isDisposed);
    return () => {
      disposed = true;
      stops.forEach((stop) => stop());
    };
  }, []);
  return null;
}
