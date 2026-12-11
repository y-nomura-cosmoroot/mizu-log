"use client";

import { useEffect, useMemo } from "react";
import { ymKey } from "@/lib/calendar";
import { healthVitalsOn, type HealthVital } from "@/lib/health";
import { ensureHealthLoaded } from "@/native/healthClient";
import { useUiStore } from "@/stores/useUiStore";
import type { RecordDate } from "@/types/records";

const EMPTY: HealthVital[] = [];

/**
 * 表示日のヘルスコネクトの値（体温・血圧・体重・心拍数。心拍数は1時間に1つ）。
 * 画面を開いたとき・日付を変えたとき・読み直しの合図（epoch）で、古ければ読み直す。
 * オフ・許可なし・まだ読めていなければ空
 */
export function useHealthVitals(date: RecordDate): HealthVital[] {
  const active = useUiStore((s) => s.health.enabled && s.health.status === "ok");
  const month = useUiStore((s) => s.health.byMonth[ymKey(date)]);
  const day = useUiStore((s) => s.health.heartByDate[date]);
  const epoch = useUiStore((s) => s.health.epoch);

  useEffect(() => {
    if (active) ensureHealthLoaded(date);
  }, [active, date, epoch]);

  return useMemo(
    () => (active ? healthVitalsOn(month?.vitals ?? EMPTY, day?.vitals ?? EMPTY, date) : EMPTY),
    [active, month, day, date]
  );
}
