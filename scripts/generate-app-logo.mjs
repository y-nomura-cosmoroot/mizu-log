// Android アプリのアイコン・スプラッシュの元画像と、通知の小さいアイコンを作る。
// 1. src/app/icon.svg（Web のファビコンと同じロゴ）を 1024x1024 の透明 PNG（assets/logo.png）に描き出す。
//    各サイズのアイコンは `npm run android:assets`（@capacitor/assets の easy mode）がこれから生成する。
// 2. 通知の小さいアイコン（ステータスバー・通知欄）を白抜きで res/drawable-*/ic_stat_mizulog.png に描き出す。
//    Android は小さいアイコンの色を無視して形（透明度）だけを使うので、ロゴを白一色にする。
// 使い方: node scripts/generate-app-logo.mjs
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(root, "src", "app", "icon.svg");
const OUT_DIR = path.join(root, "assets");
const SIZE = 1024;
/**
 * ロゴ本体の大きさ（キャンバスに対する割合）。端末はアイコンを円や角丸に切り抜くので、
 * 余白なしだと猫の耳としっぽの先が欠ける。円形マスクでも欠けない大きさにしてある
 */
const LOGO_RATIO = 0.7;

await mkdir(OUT_DIR, { recursive: true });

const transparent = { r: 0, g: 0, b: 0, alpha: 0 };
const inner = Math.round(SIZE * LOGO_RATIO);
const pad = Math.floor((SIZE - inner) / 2);

// SVG を高解像度で読み、inner 四方に収め（縦横比は保つ）、透明の余白を足して 1024 四方の中央に置く
const logo = await sharp(SRC, { density: 600 })
  .resize(inner, inner, { fit: "contain", background: transparent })
  .extend({ top: pad, bottom: SIZE - inner - pad, left: pad, right: SIZE - inner - pad, background: transparent })
  .png()
  .toBuffer();

await sharp(logo).toFile(path.join(OUT_DIR, "logo.png"));
console.log(`wrote ${path.relative(root, path.join(OUT_DIR, "logo.png"))}`);

// --- 通知の小さいアイコン ---------------------------------------------------
// 24dp 四方に、まわり 1dp の余白を残して描く（Android のガイドライン）
const RES_DIR = path.join(root, "android", "app", "src", "main", "res");
const STAT_ICON = "ic_stat_mizulog";
const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };

const whiteSvg = (await readFile(SRC, "utf8")).replace(/fill="#[0-9a-fA-F]{3,8}"/g, 'fill="#ffffff"');
for (const [density, scale] of Object.entries(DENSITIES)) {
  const size = Math.round(24 * scale);
  const body = Math.round(22 * scale);
  const p0 = Math.floor((size - body) / 2);
  const dir = path.join(RES_DIR, `drawable-${density}`);
  await mkdir(dir, { recursive: true });
  const out = path.join(dir, `${STAT_ICON}.png`);
  await sharp(Buffer.from(whiteSvg), { density: 600 })
    .resize(body, body, { fit: "contain", background: transparent })
    .extend({ top: p0, bottom: size - body - p0, left: p0, right: size - body - p0, background: transparent })
    .png()
    .toFile(out);
  console.log(`wrote ${path.relative(root, out)}`);
}
