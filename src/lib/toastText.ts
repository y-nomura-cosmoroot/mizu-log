/**
 * トーストの文言（React に依存しない）。同じ記録を別の入口（画面のボタン・通知のボタン）から
 * したときに同じ文言になるよう、ここで作る
 */
import type { IntakeKind } from "@/types/records";
import { pad2 } from "./time";

/** 飲水・尿量を記録したとき（例「15:00 に 飲水 +150ml をきろくしました」） */
export function intakeToastText(kind: IntakeKind, ml: number, hour: number, minute: number): string {
  const label = kind === "water" ? "飲水" : "尿量";
  return `${hour}:${pad2(minute)} に ${label} +${ml}ml をきろくしました`;
}

/** 通知の「8:00 に のんだ」「いま のんだ」で記録したとき（例「朝のおくすりを 8:00 に のんだ にしました」） */
export function medCheckToastText(timing: string, hour: number, minute: number): string {
  return `${timing}のおくすりを ${hour}:${pad2(minute)} に のんだ にしました`;
}

/** 通知のボタンを押したが、もう のんだ になっていたとき（何も変えていない） */
export function medAlreadyCheckedToastText(timing: string): string {
  return `${timing}のおくすりは もう のんだ になっています`;
}
