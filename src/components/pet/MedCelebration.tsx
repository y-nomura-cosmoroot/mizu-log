"use client";

import { useUiStore } from "@/stores/useUiStore";
import IconCat from "./IconCat";
import styles from "./MedCelebration.module.css";

/**
 * 「のんだ！」で記録したとき、画面の下から出てくる猫のカード（器なし。カリカリを食べる → ぴょん）。
 * おくすりタブの「のんだ！」と、通知の「のんだ」ボタンで出る（useUiStore の startPetMed）。
 * 押せるものを覆わないよう、カードは押しても何も起きない（下のボタンがそのまま押せる）
 */
export default function MedCelebration() {
  const medAt = useUiStore((s) => s.petMedAt);
  if (!medAt) return null;
  return (
    <div key={medAt} data-testid="med-celebration" className={styles.card}>
      <IconCat mood="drink" event="med" noBowl size={160} />
    </div>
  );
}
