import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ICON_CAT_PATHS, ICON_CAT_PATH_ORDER } from "../iconCatPaths";

describe("iconCatPaths（ホームの猫の部品）", () => {
  it("部品を並び順にスペース1つでつなぐと、アプリのアイコン（src/app/icon.svg）の path と同じ", () => {
    // アイコンを描き直したら、ここが落ちる。iconCatPaths.ts の部品を切り出し直す
    const svg = readFileSync(path.join(process.cwd(), "src/app/icon.svg"), "utf8");
    const d = /<path[^>]* d="([^"]+)"/.exec(svg)?.[1];
    expect(d).toBeTruthy();
    expect(ICON_CAT_PATH_ORDER.map((k) => ICON_CAT_PATHS[k]).join(" ")).toBe(d);
  });

  it("部品はどれも閉じた1本のサブパス", () => {
    for (const k of ICON_CAT_PATH_ORDER) {
      const p = ICON_CAT_PATHS[k];
      expect(p.startsWith("M ")).toBe(true);
      expect(p.endsWith(" Z")).toBe(true);
      expect(p.match(/M /g)).toHaveLength(1);
    }
  });
});
