"use client";

import type { IntakeAdviceState } from "@/lib/intakeAdvice";
import styles from "./IntakeAdviceBubble.module.css";

/**
 * 飲水ペースの吹き出し（ホームの猫が話す。しっぽは左の猫の方）。
 * 文言は PetRow がマウントごと（=タブ切り替えのたび）に1件ランダムに選んで渡す
 * （飲み忘れの吹き出しと交互に出し入れしても、同じ文言のままにするため）
 */
export default function IntakeAdviceBubble({
  state,
  message,
}: {
  state: IntakeAdviceState;
  message: string;
}) {
  return (
    <div data-testid="intake-advice-bubble" data-state={state} className={styles.bubble}>
      {message}
    </div>
  );
}
