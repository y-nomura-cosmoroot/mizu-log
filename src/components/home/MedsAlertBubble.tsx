"use client";

import { useUiStore } from "@/stores/useUiStore";
import styles from "./MedsAlertBubble.module.css";

/**
 * 飲み忘れの吹き出し（ホームの猫が話す。今日まだのおくすりがあるとき。押すと おくすりタブ）。
 * 前は画面の上の帯だった。testid は E2E が参照するので帯のころのまま
 */
export default function MedsAlertBubble({ unchecked }: { unchecked: string[] }) {
  const setTab = useUiStore((s) => s.setTab);
  return (
    <div data-testid="med-alert-banner" onClick={() => setTab("meds")} className={styles.bubble}>
      <div className={styles.title}>飲み忘れあり！</div>
      <div className={styles.sub}>{unchecked.join("・")} がまだです</div>
      <span className={styles.chev}>›</span>
    </div>
  );
}
