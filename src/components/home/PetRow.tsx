"use client";

import { useEffect, useMemo, useState } from "react";
import { pickAdviceMessage, type IntakeAdviceState } from "@/lib/intakeAdvice";
import { homeBubbles, petMood } from "@/lib/petMood";
import { overdueTimings } from "@/lib/reminders";
import { showAndroidUi } from "@/native/buildTarget";
import { useAppStore } from "@/stores/useAppStore";
import { useUiStore } from "@/stores/useUiStore";
import IconCat from "../pet/IconCat";
import IntakeAdviceBubble from "./IntakeAdviceBubble";
import MedsAlertBubble from "./MedsAlertBubble";
import styles from "./PetRow.module.css";

/** 吹き出しが2つあるとき、入れ替える間隔 */
const BUBBLE_TURN_MS = 5_000;
/** ぐったり（おしらせの時刻から30分）を確かめ直す間隔 */
const NOW_TICK_MS = 60_000;

/**
 * ホームのいちばん上の段: アイコンの猫と、猫が話す吹き出し（飲み忘れ・水分）。
 * 吹き出しの有無で下のパネルが動かないよう、段の高さは固定（PetRow.module.css）。
 * advice / unchecked は今日のときだけ渡される（ほかの日は吹き出しなし・猫は飲んでいるだけ）
 */
export default function PetRow({
  advice,
  unchecked,
  isToday,
}: {
  advice: IntakeAdviceState | null;
  unchecked: string[];
  isToday: boolean;
}) {
  const timings = useAppStore((s) => s.timings);
  const medChecks = useAppStore((s) => s.medChecks);
  const medCheckMinutes = useAppStore((s) => s.medCheckMinutes);
  const viewDate = useUiStore((s) => s.viewDate);
  const drinkAt = useUiStore((s) => s.petDrinkAt);
  // おしらせは Android 版だけ（Web は おしらせが無いので ぐったりしない）。TimingCheckRow と同じ出し分け
  const [androidUi] = useState(showAndroidUi);
  const now = useMinuteNow();

  const overdue =
    androidUi && isToday
      ? overdueTimings(timings, medChecks, medCheckMinutes, viewDate, now).length > 0
      : false;
  const mood = petMood({ advice, overdue, hasUnchecked: unchecked.length > 0 });

  const bubbles = homeBubbles(unchecked.length > 0, advice);
  const turn = useTurn(bubbles.length);
  const current = bubbles.length ? bubbles[turn % bubbles.length] : null;
  // 文言はマウントごと（=タブ切り替えのたび）に1件。交互に出し入れしても変えない
  const message = useMemo(() => (advice ? pickAdviceMessage(advice) : ""), [advice]);

  return (
    <div data-testid="pet-row" className={styles.row}>
      <div className={styles.cat}>
        <IconCat
          key={drinkAt ?? "idle"}
          mood={mood}
          event={drinkAt ? "drink" : null}
          // 飲みすぎのときは ほめない（キラキラを出さない）
          reward={advice !== "caution"}
          size={124}
        />
      </div>
      {current && (
        <div key={current} className={styles.say}>
          {current === "meds" ? (
            <MedsAlertBubble unchecked={unchecked} />
          ) : (
            advice && <IntakeAdviceBubble state={advice} message={message} />
          )}
        </div>
      )}
    </div>
  );
}

/** 1分ごと（と画面に戻ったとき）に新しくなる現在時刻 */
function useMinuteNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const tick = () => setNow(new Date());
    const onVisible = () => {
      if (document.visibilityState === "visible") tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    const id = setInterval(tick, NOW_TICK_MS);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      clearInterval(id);
    };
  }, []);
  return now;
}

/** 吹き出しが2つ以上なら BUBBLE_TURN_MS ごとに増える番号（マウント時は 0 = 飲み忘れから） */
function useTurn(count: number): number {
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (count < 2) return;
    const id = setInterval(() => setTurn((t) => t + 1), BUBBLE_TURN_MS);
    return () => clearInterval(id);
  }, [count]);
  return turn;
}
