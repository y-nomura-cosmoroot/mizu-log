import type { IntakeAdviceState } from "./intakeAdvice";

/**
 * ホームの猫（アプリのアイコンの猫）の様子。
 * - drink: ふだん。器の水を飲んでいる（吹き出しなし）
 * - happy / thirsty / full: 水分の吹き出し（praise / urge / caution）に合わせて顔を上げる
 * - remind: 飲み忘れの吹き出しだけを話している（顔を上げる）
 * - limp: ぐったり（おしらせの時刻から30分たっても のんだ がない）
 */
export type PetMood = "drink" | "happy" | "thirsty" | "full" | "remind" | "limp";

/** ホームの吹き出しの種類。meds = 飲み忘れあり！、advice = 水分の声かけ */
export type HomeBubble = "meds" | "advice";

const ADVICE_MOOD: Record<IntakeAdviceState, PetMood> = {
  praise: "happy",
  urge: "thirsty",
  caution: "full",
};

/**
 * 猫の様子を決める。ぐったり（いま飲み忘れている）がいちばん強く、次に水分の吹き出し、
 * 次に飲み忘れの吹き出しだけ（まだの おくすりがある）、どれもなければ飲んでいる。
 * 日をまたいだ持ち越しはしない（いまの様子だけで決める）
 */
export function petMood(input: {
  advice: IntakeAdviceState | null;
  overdue: boolean;
  hasUnchecked: boolean;
}): PetMood {
  if (input.overdue) return "limp";
  if (input.advice) return ADVICE_MOOD[input.advice];
  if (input.hasUnchecked) return "remind";
  return "drink";
}

/** 猫が話す吹き出し（話す順）。2つあればホームで交互に出す。飲み忘れを先にする */
export function homeBubbles(hasUnchecked: boolean, advice: IntakeAdviceState | null): HomeBubble[] {
  const out: HomeBubble[] = [];
  if (hasUnchecked) out.push("meds");
  if (advice) out.push("advice");
  return out;
}
