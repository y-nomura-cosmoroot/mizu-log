// 患者さん向けの手順書 docs/guide/patient-guide.md から、配る PDF（docs/guide/patient-guide.pdf）を作る。
// - 「配る人（スタッフ）へ」の章と、冒頭の「下書きです…」の注記は外す
// - 題の下に、アプリのバージョン（android/app/build.gradle の versionName。せっていタブのいちばん下と同じ）と作った年月を入れる
// - 写真（docs/guide/images）はそのまま入れる。フォントは BIZ UDPゴシック（Windows に入っているもの。PDF に埋め込まれる）
// md を Playwright の Chromium で印刷する。手順書を直したら、作り直して PDF も一緒にコミットする。
// 使い方: npm run guide:pdf
import { readFile, writeFile, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";
import MarkdownIt from "markdown-it";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const GUIDE_DIR = path.join(root, "docs", "guide");
const SRC = path.join(GUIDE_DIR, "patient-guide.md");
const OUT = path.join(GUIDE_DIR, "patient-guide.pdf");
const GRADLE = path.join(root, "android", "app", "build.gradle");
const TITLE = "みずログ（Android アプリ）の つかいかた";
const STAFF_SECTION = /\n-{3,}\s*\n+## 配る人（スタッフ）へ[\s\S]*$/;

const versionName = (await readFile(GRADLE, "utf8")).match(/versionName\s+"([^"]+)"/)?.[1];
if (!versionName) throw new Error(`versionName が見つかりません: ${GRADLE}`);

let md = await readFile(SRC, "utf8");
if (!STAFF_SECTION.test(md)) {
  // 見出しが変わったときに、スタッフ向けの章を患者さんに配ってしまわないよう止める
  throw new Error("「## 配る人（スタッフ）へ」の章が見つかりません。STAFF_SECTION を直してください");
}
md = md.replace(STAFF_SECTION, "\n").replace(/^> 下書きです.*\r?\n/m, "");

const now = new Date();
const subtitle = `バージョン ${versionName} ・ ${now.getFullYear()}年${now.getMonth() + 1}月`;
const body = new MarkdownIt().render(md).replace(/(<\/h1>)/, `$1\n<p class="ver">${subtitle}</p>`);

const css = `
@page { size: A4; margin: 14mm 15mm 16mm; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body {
  font-family: "BIZ UDPGothic", "BIZ UDPゴシック", "Noto Sans JP", "Yu Gothic", sans-serif;
  font-size: 12.5pt; line-height: 1.8; color: #1a2a3a; margin: 0;
}
h1 { font-size: 21pt; line-height: 1.4; margin: 0 0 2mm; color: #0f4c81; }
.ver { margin: 0 0 4mm; color: #5a6b7c; font-size: 11pt; }
h2 {
  font-size: 16.5pt; line-height: 1.4; margin: 9mm 0 3mm; padding: 2mm 3mm;
  background: #e8f3fc; border-left: 5px solid #2b8fd6; border-radius: 2px;
  break-after: avoid;
}
h3 { font-size: 14pt; margin: 6mm 0 2mm; color: #0f4c81; break-after: avoid; }
p { margin: 2mm 0; }
ul, ol { margin: 2mm 0; padding-left: 7mm; }
li { margin: 1.2mm 0; }
li > p { margin: 1mm 0; }
blockquote {
  margin: 3mm 0; padding: 2mm 4mm; background: #fff6e0; border-left: 5px solid #f0a020;
  border-radius: 2px; break-inside: avoid;
}
blockquote p { margin: 1mm 0; }
hr { border: none; border-top: 1px solid #c8d4e0; margin: 6mm 0; }
code { font-family: inherit; font-weight: bold; background: #eef3f8; padding: 0 1mm; border-radius: 2px; }
/* マーカーは単色の背景にする（グラデーションは PDF のビューアによって色が変わった） */
strong { font-weight: 700; background: #fff0a0; padding: 0 0.6mm; border-radius: 1px; }
p:has(> img) { text-align: center; margin: 3mm 0 4mm; break-inside: avoid; }
/* 写真は高さを抑えて、1ページに2枚入るようにする */
img { max-width: 85mm; max-height: 92mm; border: 1px solid #b8c4d0; border-radius: 3mm; break-inside: avoid; }
`;

const html = `<!DOCTYPE html>
<html lang="ja"><head><meta charset="utf-8">
<base href="${pathToFileURL(GUIDE_DIR).href}/">
<title>${TITLE}</title>
<style>${css}</style></head>
<body>${body}</body></html>
`;

// 写真を相対パスで読むため、HTML はファイルにして file:// で開く
const tmp = await mkdtemp(path.join(os.tmpdir(), "mizu-log-guide-"));
const browser = await chromium.launch();
try {
  const htmlPath = path.join(tmp, "guide.html");
  await writeFile(htmlPath, html, "utf8");
  const page = await browser.newPage();
  await page.goto(pathToFileURL(htmlPath).href, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  await page.pdf({
    path: OUT,
    format: "A4",
    printBackground: true,
    preferCSSPageSize: true,
    displayHeaderFooter: true,
    headerTemplate: "<span></span>",
    footerTemplate:
      '<div style="width:100%;text-align:center;font-size:9pt;color:#7a8a9a;font-family:sans-serif">' +
      '<span class="pageNumber"></span> / <span class="totalPages"></span></div>',
  });
} finally {
  await browser.close();
  await rm(tmp, { recursive: true, force: true });
}
console.log(path.relative(root, OUT));
