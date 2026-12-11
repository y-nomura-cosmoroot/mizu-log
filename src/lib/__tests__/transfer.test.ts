import { describe, expect, it } from "vitest";
import type { AppData } from "@/types/records";
import { ALL_WEEKDAYS } from "../constants";
import { PERSIST_VERSION, initialAppData } from "../migrate";
import {
  EXPORT_APP,
  EXPORT_KIND,
  buildExport,
  exportFileName,
  formatExportedAt,
  hasAnyData,
  parseExport,
  summarize,
} from "../transfer";

const D = "2026-08-14";
const ALL = [...ALL_WEEKDAYS];
const NOW = new Date(2026, 7, 14, 9, 5);

function sample(): AppData {
  return {
    intakes: [
      { id: "w1", kind: "water", ml: 150, recordDate: D, recordedAt: "2026-08-14T08:10" },
      { id: "w2", kind: "water", ml: 200, recordDate: "2026-08-12", recordedAt: "2026-08-12T16:00" },
      { id: "u1", kind: "urine", ml: 100, recordDate: D, recordedAt: "2026-08-14T08:30" },
    ],
    vitals: [
      {
        id: "v1",
        recordDate: D,
        recordedAt: "2026-08-14T07:00",
        temp: "36.5",
        bpSys: "120",
        bpDia: "80",
        pulse: "70",
        weight: "",
      },
    ],
    flags: [
      { id: "f1", kind: "stool", recordDate: D, recordedAt: "2026-08-14T07:30" },
      { id: "f2", kind: "meal", recordDate: D, recordedAt: "2026-08-14T08:00" },
      { id: "f3", kind: "meal", recordDate: "2026-08-13", recordedAt: "2026-08-13T12:00" },
    ],
    medChecks: { [D]: { 朝: 8 }, "2026-08-10": { 晩: 0 } },
    medCheckMinutes: { [D]: { 朝: 15 } },
    timings: [
      { name: "朝", weekdays: ALL, reminder: { kind: "time", hour: 8, minute: 0 } },
      { name: "晩", weekdays: [1, 3, 5], reminder: { kind: "after", base: "朝", hours: 12 } },
    ],
    medicines: [
      { id: "m1", name: "タケキャブ", doseAmount: "1", doseUnit: "錠", timings: ["朝", "晩"] },
    ],
  };
}

describe("buildExport / parseExport", () => {
  it("書き出して読み込むと元のデータに戻る", () => {
    const data = sample();
    const result = parseExport(buildExport(data, NOW));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data).toEqual(data);
    expect(result.exportedAt).toBe("2026-08-14T09:05");
  });

  it("書き出しには store の関数や hasHydrated を含めない", () => {
    const store = { ...sample(), hasHydrated: true, addIntake: () => "x" };
    const json = JSON.parse(buildExport(store, NOW));
    expect(json).toMatchObject({ app: EXPORT_APP, kind: EXPORT_KIND, version: PERSIST_VERSION });
    expect(Object.keys(json.state).sort()).toEqual(Object.keys(sample()).sort());
  });

  it("空・JSON でない・別アプリの JSON は理由つきで失敗する", () => {
    expect(parseExport("")).toEqual({ ok: false, reason: "empty" });
    expect(parseExport("  \n")).toEqual({ ok: false, reason: "empty" });
    expect(parseExport("{not json")).toEqual({ ok: false, reason: "not-json" });
    expect(parseExport("[]")).toEqual({ ok: false, reason: "not-mizu-log" });
    expect(parseExport('"x"')).toEqual({ ok: false, reason: "not-mizu-log" });
    expect(parseExport(JSON.stringify({ app: "other", kind: "export", version: 3, state: {} }))).toEqual({
      ok: false,
      reason: "not-mizu-log",
    });
    // localStorage の生エンベロープ（{state, version}）はファイルとして受け付けない
    expect(parseExport(JSON.stringify({ state: sample(), version: 3 }))).toEqual({
      ok: false,
      reason: "not-mizu-log",
    });
  });

  it("みずログのファイルでも version・state が壊れていれば broken", () => {
    const base = { app: EXPORT_APP, kind: EXPORT_KIND };
    for (const bad of [
      { ...base, version: 3 },
      { ...base, version: 3, state: [] },
      { ...base, version: "3", state: {} },
      { ...base, version: 0, state: {} },
      { ...base, version: 2.5, state: {} },
    ]) {
      expect(parseExport(JSON.stringify(bad))).toEqual({ ok: false, reason: "broken" });
    }
  });

  it("新しい版のアプリで書き出したファイルは読めない（アプリを新しくしてもらう）", () => {
    const text = JSON.stringify({
      app: EXPORT_APP,
      kind: EXPORT_KIND,
      version: PERSIST_VERSION + 1,
      state: sample(),
    });
    expect(parseExport(text)).toEqual({ ok: false, reason: "newer-version" });
  });

  it("v2（14時起点）の中身も暦日へ移行して読み込む", () => {
    const v2state = {
      intakes: [
        // 旧モデル: 翌6時の記録は記録日 8/14 のまま翌暦日の recordedAt を持つ
        { id: "a", kind: "water", ml: 120, recordDate: D, recordedAt: "2026-08-15T06:00" },
      ],
      vitals: [],
      flags: [],
      medChecks: { [D]: { 朝: 8 } },
      timings: ["朝", "晩"],
      medicines: [],
    };
    const result = parseExport(
      JSON.stringify({ app: EXPORT_APP, kind: EXPORT_KIND, version: 2, state: v2state })
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.intakes[0].recordDate).toBe("2026-08-15");
    expect(result.data.medChecks).toEqual({ "2026-08-15": { 朝: 8 } });
    expect(result.data.medCheckMinutes).toEqual({});
    expect(result.data.timings).toEqual([
      { name: "朝", weekdays: ALL },
      { name: "晩", weekdays: ALL },
    ]);
  });

  it("medCheckMinutes が無い v3 ファイルも読める。型不正なレコード・不正な通知設定は除く", () => {
    const state: Record<string, unknown> = { ...sample() };
    delete state.medCheckMinutes;
    state.intakes = [...sample().intakes, { id: "bad", kind: "tea", ml: 1, recordDate: D, recordedAt: "x" }];
    state.timings = [
      { name: "朝", weekdays: ALL, reminder: { kind: "time", hour: 99, minute: 0 } },
      { name: "晩", weekdays: ALL, reminder: { kind: "after", base: "無い", hours: 12 } },
    ];
    const result = parseExport(
      JSON.stringify({ app: EXPORT_APP, kind: EXPORT_KIND, version: 3, state })
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.medCheckMinutes).toEqual({});
    expect(result.data.intakes.map((r) => r.id)).toEqual(["w1", "w2", "u1"]);
    expect(result.data.timings).toEqual([
      { name: "朝", weekdays: ALL },
      { name: "晩", weekdays: ALL },
    ]);
  });
});

describe("exportFileName", () => {
  it("mizu-log-YYYYMMDD-HHmm.json", () => {
    expect(exportFileName(NOW)).toBe("mizu-log-20260814-0905.json");
    expect(exportFileName(new Date(2027, 0, 2, 23, 59))).toBe("mizu-log-20270102-2359.json");
  });
});

describe("formatExportedAt", () => {
  it("YYYY-MM-DDTHH:mm を「2026/8/14 9:05」の形にする（分は2桁のまま）", () => {
    expect(formatExportedAt("2026-08-14T09:05")).toBe("2026/8/14 9:05");
    expect(formatExportedAt("2027-12-31T00:00")).toBe("2027/12/31 0:00");
    expect(formatExportedAt(JSON.parse(buildExport(sample(), NOW)).exportedAt)).toBe(
      "2026/8/14 9:05"
    );
  });

  it("形が違えば空文字（古いファイル・手で書き換えたファイル）", () => {
    expect(formatExportedAt("")).toBe("");
    expect(formatExportedAt("2026-08-14")).toBe("");
    expect(formatExportedAt("2026-08-14T09:05:00")).toBe("");
  });
});

describe("summarize", () => {
  it("期間・日数・種類ごとの件数を数える（内服チェックだけの日も日数に入れる）", () => {
    expect(summarize(sample())).toEqual({
      firstDate: "2026-08-10",
      lastDate: D,
      dayCount: 4, // 8/10(内服のみ) 8/12 8/13 8/14
      water: 2,
      urine: 1,
      vitals: 1,
      stool: 1,
      meal: 2,
      medChecks: 2,
      timings: 2,
      medicines: 1,
    });
  });

  it("記録が無ければ期間は null・日数は 0", () => {
    expect(summarize(initialAppData())).toMatchObject({ firstDate: null, lastDate: null, dayCount: 0 });
  });
});

describe("hasAnyData", () => {
  it("初期状態（タイミングだけ）は false", () => {
    expect(hasAnyData(initialAppData())).toBe(false);
    expect(hasAnyData({ ...initialAppData(), medChecks: { [D]: {} } })).toBe(false);
  });

  it("記録・内服チェック・薬のどれかがあれば true", () => {
    const base = initialAppData();
    expect(hasAnyData({ ...base, intakes: sample().intakes })).toBe(true);
    expect(hasAnyData({ ...base, vitals: sample().vitals })).toBe(true);
    expect(hasAnyData({ ...base, flags: sample().flags })).toBe(true);
    expect(hasAnyData({ ...base, medChecks: { [D]: { 朝: 0 } } })).toBe(true);
    expect(hasAnyData({ ...base, medicines: sample().medicines })).toBe(true);
  });
});
