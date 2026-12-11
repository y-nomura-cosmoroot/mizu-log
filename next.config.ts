import type { NextConfig } from "next";

/**
 * ビルド先。`BUILD_TARGET=android`（npm run build:android）のときだけ Android 用に静的書き出しする。
 * それ以外（dev / 本番Web / E2E）は今までどおりの Web ビルド。
 */
const target = process.env.BUILD_TARGET === "android" ? "android" : "web";

const common: NextConfig = {
  // dev時の左下インジケーターがボトムナビ(nav-home)へのクリックを遮り
  // E2Eが失敗するため無効化する（本番ビルドには影響しない）
  devIndicators: false,
  // クライアントが出し分けに使う（src/native/buildTarget.ts）。ビルド時に埋め込まれる
  env: { NEXT_PUBLIC_BUILD_TARGET: target },
};

const nextConfig: NextConfig =
  target === "android"
    ? {
        ...common,
        // Capacitor の WebView に載せる静的ファイルを out/ に書き出す。
        // distDir を既定(.next)以外にすると書き出し先がそちらに変わるので、ここでは指定しない
        output: "export",
        // pageExtensions は既定のまま。`*.web.ts` のルート（OCR の API など）は書き出しに含まれない
      }
    : {
        ...common,
        // E2Eはユーザのdevサーバー(.next)と衝突しないよう別ディレクトリでビルドする
        // (playwright.config.ts が NEXT_DIST_DIR=.next-e2e を設定して起動する)
        distDir: process.env.NEXT_DIST_DIR || ".next",
        // `*.web.ts(x)` は Web ビルドにだけ含めるルート（サーバーが要る API など）
        pageExtensions: ["web.tsx", "web.ts", "tsx", "ts", "jsx", "js"],
      };

export default nextConfig;
