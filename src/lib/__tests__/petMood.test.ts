import { describe, expect, it } from "vitest";
import { homeBubbles, petMood } from "../petMood";

describe("petMood（ホームの猫の様子）", () => {
  it("どれもなければ 飲んでいる", () => {
    expect(petMood({ advice: null, overdue: false, hasUnchecked: false })).toBe("drink");
  });

  it("水分の吹き出しに合わせる（praise→happy / urge→thirsty / caution→full）", () => {
    expect(petMood({ advice: "praise", overdue: false, hasUnchecked: false })).toBe("happy");
    expect(petMood({ advice: "urge", overdue: false, hasUnchecked: false })).toBe("thirsty");
    expect(petMood({ advice: "caution", overdue: false, hasUnchecked: false })).toBe("full");
  });

  it("飲み忘れの吹き出しだけなら 顔を上げて話す", () => {
    expect(petMood({ advice: null, overdue: false, hasUnchecked: true })).toBe("remind");
  });

  it("水分の吹き出しが 飲み忘れの吹き出しより先（どちらも話すが、姿勢は水分に合わせる）", () => {
    expect(petMood({ advice: "urge", overdue: false, hasUnchecked: true })).toBe("thirsty");
  });

  it("30分すぎの飲み忘れ（ぐったり）が いちばん強い", () => {
    expect(petMood({ advice: "praise", overdue: true, hasUnchecked: true })).toBe("limp");
    expect(petMood({ advice: null, overdue: true, hasUnchecked: true })).toBe("limp");
  });
});

describe("homeBubbles（猫が話す吹き出し）", () => {
  it("なし・飲み忘れだけ・水分だけ", () => {
    expect(homeBubbles(false, null)).toEqual([]);
    expect(homeBubbles(true, null)).toEqual(["meds"]);
    expect(homeBubbles(false, "praise")).toEqual(["advice"]);
  });

  it("両方あれば 飲み忘れが先（ホームで交互に出す）", () => {
    expect(homeBubbles(true, "urge")).toEqual(["meds", "advice"]);
  });
});
