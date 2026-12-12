import { describe, expect, it } from "vitest";
import { intakeToastText, medAlreadyCheckedToastText, medCheckToastText } from "../toastText";

describe("トーストの文言", () => {
  it("飲水・尿量: 時刻（分は2桁）と量。ホームのボタンと通知のボタンで同じ", () => {
    expect(intakeToastText("water", 150, 15, 0)).toBe("15:00 に 飲水 +150ml をきろくしました");
    expect(intakeToastText("urine", 200, 0, 5)).toBe("0:05 に 尿量 +200ml をきろくしました");
  });

  it("通知の「8:00 に のんだ」「いま のんだ」: 記録した時刻（分は2桁）", () => {
    expect(medCheckToastText("朝", 8, 0)).toBe("朝のおくすりを 8:00 に のんだ にしました");
    expect(medCheckToastText("晩", 21, 5)).toBe("晩のおくすりを 21:05 に のんだ にしました");
  });

  it("通知のボタンを押したが、もう のんだ だったとき", () => {
    expect(medAlreadyCheckedToastText("朝")).toBe("朝のおくすりは もう のんだ になっています");
  });
});
