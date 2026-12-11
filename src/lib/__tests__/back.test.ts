import { describe, expect, it } from "vitest";
import { backAction, type BackState } from "../back";

const base: BackState = {
  cameraSheetOpen: false,
  sheetOpen: false,
  calOpen: false,
  hourDropOpen: false,
  medsMasterMode: false,
  tab: "home",
};

describe("backAction（Android の戻るボタン）", () => {
  it("ホームタブで何も開いていなければアプリを背面へ", () => {
    expect(backAction(base)).toBe("minimize");
  });

  it("ほかのタブならホームタブへ戻る", () => {
    for (const tab of ["input", "meds", "history"]) {
      expect(backAction({ ...base, tab })).toBe("goHome");
    }
  });

  it("上にあるものから1つずつ閉じる", () => {
    const all: BackState = {
      cameraSheetOpen: true,
      sheetOpen: true,
      calOpen: true,
      hourDropOpen: true,
      medsMasterMode: true,
      tab: "meds",
    };
    expect(backAction(all)).toBe("closeCameraSheet");
    expect(backAction({ ...all, cameraSheetOpen: false })).toBe("closeSheet");
    expect(backAction({ ...all, cameraSheetOpen: false, sheetOpen: false })).toBe("closeCalendar");
    expect(
      backAction({ ...all, cameraSheetOpen: false, sheetOpen: false, calOpen: false })
    ).toBe("closeHourDrop");
    expect(
      backAction({
        ...all,
        cameraSheetOpen: false,
        sheetOpen: false,
        calOpen: false,
        hourDropOpen: false,
      })
    ).toBe("exitMasterMode");
  });
});
