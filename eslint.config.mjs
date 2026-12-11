import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // E2E用の本番ビルド出力（playwright.config.ts が NEXT_DIST_DIR で生成）
    ".next-e2e/**",
    // Claude Design のデザインモック（実装対象外の参照資料）
    "design/**",
    // Capacitor の Android プロジェクト（cap sync がコピーした Web 資産を含む）
    "android/**",
    // ビルド/セットアップ用の素のNode CJSスクリプト（アプリコードのTS/ESM規約対象外）
    "scripts/**",
  ]),
]);

export default eslintConfig;
