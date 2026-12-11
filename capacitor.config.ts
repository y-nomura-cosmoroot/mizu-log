import type { CapacitorConfig } from "@capacitor/cli";

/**
 * Android アプリ（Capacitor）の設定。
 *
 * 絶対に変えないもの: appId（と android.scheme / server.hostname を足すこと）。
 * localStorage の保存先（オリジン）がこれで決まるため、変えると端末の記録が読めなくなる。
 * デバッグ版は android/app/build.gradle の applicationIdSuffix ".debug" で別アプリになる
 */
const config: CapacitorConfig = {
  appId: "jp.ynomura.mizulog",
  appName: "みずログ",
  // `npm run build:android`（BUILD_TARGET=android の静的書き出し）の出力先
  webDir: "out",
  plugins: {
    // Android 15 以降の edge-to-edge 対策。ステータスバー・ナビゲーションバーの高さを
    // CSS 変数 --safe-area-inset-* として渡す（globals.css の --inset-top / --inset-bottom が受ける）。
    // WebView が古いと、代わりに WebView 自体をバーの内側に縮め、変数は 0 になる（どちらでも重ならない）
    SystemBars: {
      insetsHandling: "css",
      // layout.tsx が Android ビルドで viewport-fit=cover を付けるので、最初からそう伝えて起動時のガタつきを防ぐ
      initialViewportFitValueHint: "cover",
      // 画面は常に明るい色なので、端末がダークモードでもバーのアイコンは濃い色にする
      // （DEFAULT だとダークモードで白アイコンになり、明るいヘッダーの上で見えなくなる）
      style: "LIGHT",
    },
    // 通知の小さいアイコン（白抜き。scripts/generate-app-logo.mjs が作る）と色。
    // 予約のたびにも同じ値を渡している（src/native/notifications.ts）
    LocalNotifications: {
      smallIcon: "ic_stat_mizulog",
      iconColor: "#2b8fd6",
    },
  },
};

export default config;
