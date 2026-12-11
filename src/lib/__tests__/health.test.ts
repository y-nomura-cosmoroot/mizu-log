import { describe, expect, it } from "vitest";
import type { VitalRecord } from "@/types/records";
import {
  dayRange,
  healthVitalsOn,
  isHealthVital,
  latestWith,
  monthRange,
  toHealthVitals,
  type HealthSampleInput,
  type HealthVital,
} from "../health";

/**
 * ヘルスコネクトは時刻を UTC の ISO で返す。テストを実行する PC のタイムゾーンに依らないよう、
 * 端末時刻（ローカル）の Date から ISO を作り、期待値はローカルの記録日・時刻で書く
 */
const iso = (y: number, mo: number, d: number, h: number, mi: number, s = 0) =>
  new Date(y, mo - 1, d, h, mi, s).toISOString();

const sample = (
  kind: HealthSampleInput["kind"],
  value: number,
  at: string,
  extra: Partial<HealthSampleInput> = {}
): HealthSampleInput => ({ kind, value, startDate: at, ...extra });

describe("toHealthVitals: 時刻の変換", () => {
  it("UTC の ISO を端末時刻の記録日・時刻（分まで）にする", () => {
    const [v] = toHealthVitals([sample("temp", 36.8, iso(2026, 12, 11, 8, 10, 45))]);
    expect(v.recordDate).toBe("2026-12-11");
    expect(v.recordedAt).toBe("2026-12-11T08:10");
    expect(v.fromHealth).toBe(true);
  });

  it("0時をまたぐ値は端末時刻の日の記録になる（UTC の日付ではない）", () => {
    const vitals = toHealthVitals([
      sample("weight", 61, iso(2026, 12, 11, 23, 59)),
      sample("weight", 60.5, iso(2026, 12, 12, 0, 1)),
    ]);
    expect(vitals.map((v) => [v.recordDate, v.recordedAt])).toEqual([
      ["2026-12-11", "2026-12-11T23:59"],
      ["2026-12-12", "2026-12-12T00:01"],
    ]);
  });

  it("時刻順に並べる（入力の順は問わない）", () => {
    const vitals = toHealthVitals([
      sample("temp", 37.2, iso(2026, 12, 11, 12, 20)),
      sample("temp", 36.8, iso(2026, 12, 11, 8, 10)),
    ]);
    expect(vitals.map((v) => v.temp)).toEqual(["36.8", "37.2"]);
  });

  it("読めない時刻・0 以下・数でない値は捨てる", () => {
    const vitals = toHealthVitals([
      sample("temp", 36.5, "not-a-date"),
      sample("temp", 0, iso(2026, 12, 11, 9, 0)),
      sample("weight", -1, iso(2026, 12, 11, 9, 0)),
      sample("pulse", Number.NaN, iso(2026, 12, 11, 9, 0)),
      sample("bp", 0, iso(2026, 12, 11, 9, 0)),
    ]);
    expect(vitals).toEqual([]);
  });
});

describe("toHealthVitals: 値の丸めと形", () => {
  const at = iso(2026, 12, 11, 9, 0);
  const one = (s: HealthSampleInput) => toHealthVitals([s])[0];

  it("体温は小数1桁（37 は 37.0）", () => {
    expect(one(sample("temp", 36.84, at)).temp).toBe("36.8");
    expect(one(sample("temp", 37, at)).temp).toBe("37.0");
  });

  it("体重は小数1桁まで、末尾の .0 は付けない", () => {
    expect(one(sample("weight", 60.75, at)).weight).toBe("60.8");
    expect(one(sample("weight", 60.04, at)).weight).toBe("60");
    expect(one(sample("weight", 61, at)).weight).toBe("61");
  });

  it("血圧は上下とも整数。下が無ければ空", () => {
    const v = one(sample("bp", 128.4, at, { systolic: 128.4, diastolic: 82.6 }));
    expect([v.bpSys, v.bpDia]).toEqual(["128", "83"]);
    expect(one(sample("bp", 130, at)).bpDia).toBe("");
    expect(one(sample("bp", 130, at)).bpSys).toBe("130");
  });

  it("脈拍（心拍数）は整数", () => {
    expect(one(sample("pulse", 72.5, at)).pulse).toBe("73");
  });

  it("1件にはその項目だけが入り、ほかの項目は空。書いたアプリ名を持つ", () => {
    const v = one(sample("temp", 36.5, at, { sourceName: "com.example.thermo" }));
    expect(v).toMatchObject({
      temp: "36.5",
      bpSys: "",
      bpDia: "",
      pulse: "",
      weight: "",
      sourceName: "com.example.thermo",
    });
  });
});

describe("toHealthVitals: 心拍数は1時間に1つ（その時間の最後の値）", () => {
  it("時間ごとに最後の1つだけ残す（秒まで見て最後を選ぶ）", () => {
    const vitals = toHealthVitals([
      sample("pulse", 70, iso(2026, 12, 11, 9, 10), { platformId: "r1" }),
      sample("pulse", 85, iso(2026, 12, 11, 9, 50, 30), { platformId: "r1" }),
      sample("pulse", 80, iso(2026, 12, 11, 9, 50, 0), { platformId: "r1" }),
      sample("pulse", 90, iso(2026, 12, 11, 10, 5), { platformId: "r1" }),
    ]);
    expect(vitals.map((v) => [v.recordedAt, v.pulse])).toEqual([
      ["2026-12-11T09:50", "85"],
      ["2026-12-11T10:05", "90"],
    ]);
  });

  it("日が違えば同じ時でも別に残す", () => {
    const vitals = toHealthVitals([
      sample("pulse", 70, iso(2026, 12, 10, 9, 10)),
      sample("pulse", 75, iso(2026, 12, 11, 9, 10)),
    ]);
    expect(vitals.map((v) => v.pulse)).toEqual(["70", "75"]);
  });

  it("心拍数以外は間引かない", () => {
    const vitals = toHealthVitals([
      sample("temp", 36.5, iso(2026, 12, 11, 9, 10)),
      sample("temp", 36.9, iso(2026, 12, 11, 9, 40)),
      sample("pulse", 70, iso(2026, 12, 11, 9, 20)),
    ]);
    expect(vitals.map((v) => v.temp || `p${v.pulse}`)).toEqual(["36.5", "p70", "36.9"]);
  });

  it("同じ記録（platformId）のサンプルでも id は重ならない", () => {
    const vitals = toHealthVitals([
      sample("pulse", 70, iso(2026, 12, 11, 9, 10), { platformId: "r1" }),
      sample("pulse", 71, iso(2026, 12, 11, 10, 10), { platformId: "r1" }),
    ]);
    expect(new Set(vitals.map((v) => v.id)).size).toBe(2);
  });
});

describe("healthVitalsOn: 表示日の分だけ取り出す", () => {
  it("月の分（体温・血圧・体重）と日の分（心拍数）から表示日だけを時刻順で", () => {
    const month = toHealthVitals([
      sample("temp", 36.6, iso(2026, 12, 10, 9, 0)),
      sample("temp", 37.2, iso(2026, 12, 11, 12, 20)),
      sample("weight", 60.8, iso(2026, 12, 11, 7, 0)),
    ]);
    const day = toHealthVitals([sample("pulse", 72, iso(2026, 12, 11, 8, 30))]);
    const on = healthVitalsOn(month, day, "2026-12-11");
    expect(on.map((v) => v.recordedAt)).toEqual([
      "2026-12-11T07:00",
      "2026-12-11T08:30",
      "2026-12-11T12:20",
    ]);
  });
});

describe("monthRange / dayRange（端末のタイムゾーンの 0:00 から）", () => {
  it("月: 1日 0:00 〜 翌月1日 0:00（12月は翌年の1月まで）", () => {
    const { start, end } = monthRange("2026-12");
    expect(start).toEqual(new Date(2026, 11, 1));
    expect(end).toEqual(new Date(2027, 0, 1));
  });

  it("日: 0:00 〜 翌日 0:00（月末は翌月1日まで）", () => {
    const { start, end } = dayRange("2026-11-30");
    expect(start).toEqual(new Date(2026, 10, 30));
    expect(end).toEqual(new Date(2026, 11, 1));
  });
});

describe("latestWith: 入力画面の「◯時の記録」", () => {
  const D = "2026-12-11";
  const app = (hm: string, patch: Partial<VitalRecord>): VitalRecord => ({
    id: `a-${hm}`,
    recordedAt: `${D}T${hm}`,
    recordDate: D,
    temp: "",
    bpSys: "",
    bpDia: "",
    pulse: "",
    weight: "",
    ...patch,
  });
  const hc = (hm: string, patch: Partial<VitalRecord>): HealthVital => ({
    ...app(hm, patch),
    id: `h-${hm}`,
    fromHealth: true,
  });

  it("ヘルスコネクトの方が新しければ、そちら", () => {
    const r = latestWith([app("10:00", { temp: "35.0" })], [hc("13:21", { temp: "37.4" })], "temp");
    expect(r?.fromHealth).toBe(true);
    expect(r?.vital.temp).toBe("37.4");
  });

  it("みずログの方が新しければ、みずログ", () => {
    const r = latestWith([app("15:00", { temp: "36.5" })], [hc("13:21", { temp: "37.4" })], "temp");
    expect(r?.fromHealth).toBe(false);
    expect(r?.vital.temp).toBe("36.5");
  });

  it("同じ時刻（分まで同じ）ならみずログ", () => {
    const r = latestWith([app("13:21", { temp: "36.5" })], [hc("13:21", { temp: "37.4" })], "temp");
    expect(r?.fromHealth).toBe(false);
  });

  it("その項目が入っている記録だけを比べる（血圧は上で見る）", () => {
    const appVitals = [app("15:00", { temp: "36.5" }), app("09:00", { bpSys: "120", bpDia: "80" })];
    const r = latestWith(appVitals, [hc("11:05", { bpSys: "125", bpDia: "80" })], "bp");
    expect(r?.fromHealth).toBe(true);
    expect(r?.vital.bpSys).toBe("125");
  });

  it("並びの順ではなく時刻で最新を選ぶ", () => {
    const appVitals = [app("15:00", { weight: "60" }), app("08:00", { weight: "61" })];
    expect(latestWith(appVitals, [], "weight")?.vital.weight).toBe("60");
  });

  it("片方だけでも出し、どちらにも無ければ null", () => {
    expect(latestWith([], [hc("08:00", { pulse: "70" })], "pulse")?.fromHealth).toBe(true);
    expect(latestWith([app("08:00", { pulse: "70" })], [], "pulse")?.fromHealth).toBe(false);
    expect(latestWith([app("08:00", { temp: "36.5" })], [], "pulse")).toBeNull();
  });
});

describe("isHealthVital", () => {
  it("ヘルスコネクトの値だけ true", () => {
    const [h] = toHealthVitals([sample("temp", 36.5, iso(2026, 12, 11, 9, 0))]);
    const plain = { ...h, fromHealth: undefined };
    expect(isHealthVital(h)).toBe(true);
    expect(isHealthVital(plain)).toBe(false);
  });
});
