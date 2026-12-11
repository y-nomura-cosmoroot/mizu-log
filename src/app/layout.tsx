import type { Metadata, Viewport } from "next";
import { Noto_Sans_JP } from "next/font/google";
import { IS_ANDROID_BUILD } from "@/native/buildTarget";
import "./globals.css";

const notoSansJp = Noto_Sans_JP({
  weight: ["400", "500", "700", "900"],
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "みずログ",
  description: "飲水量・尿量・バイタルをかんたんに記録するアプリ",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // スマホで入力欄フォーカス時の自動ズーム（フォーカスを外しても戻らない）を防ぐ
  maximumScale: 1,
  userScalable: false,
  // Android アプリは画面の端まで描画する（システムバーとの余白は globals.css の --inset-* で取る）。
  // Web では付けない（iPhone の Safari で余白の出方が変わるため）
  ...(IS_ANDROID_BUILD ? { viewportFit: "cover" as const } : {}),
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ja">
      <body className={notoSansJp.className}>{children}</body>
    </html>
  );
}
