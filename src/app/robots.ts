import type { MetadataRoute } from "next";

// Android ビルド（output: "export"）では静的に書き出すことを明示しないとビルドが止まる。
// Web ビルドでも元から静的生成なので挙動は変わらない
export const dynamic = "force-static";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", disallow: "/" },
  };
}
