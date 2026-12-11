/**
 * Android の戻るボタンで何を閉じるか（純粋関数）。上にあるものから1つずつ閉じる:
 * カメラのシート → 編集シート → カレンダー → 時刻のドロップダウン → マスタ編集 → ホームタブへ → アプリを背面へ。
 * タブの切り替えはブラウザの履歴に積んでいないので、WebView の「戻る」に任せるとアプリがすぐ閉じてしまう
 */
export type BackAction =
  | "closeCameraSheet"
  | "closeSheet"
  | "closeCalendar"
  | "closeHourDrop"
  | "exitMasterMode"
  | "goHome"
  /** 閉じるものが無い → アプリを背面へ（終了はしない） */
  | "minimize";

export interface BackState {
  cameraSheetOpen: boolean;
  sheetOpen: boolean;
  calOpen: boolean;
  hourDropOpen: boolean;
  medsMasterMode: boolean;
  tab: string;
}

export function backAction(s: BackState): BackAction {
  if (s.cameraSheetOpen) return "closeCameraSheet";
  if (s.sheetOpen) return "closeSheet";
  if (s.calOpen) return "closeCalendar";
  if (s.hourDropOpen) return "closeHourDrop";
  if (s.medsMasterMode) return "exitMasterMode";
  if (s.tab !== "home") return "goHome";
  return "minimize";
}
