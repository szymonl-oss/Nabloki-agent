import { ImageResponse } from "next/og";
import { getTranslations } from "next-intl/server";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "Nabloki";

export default async function OgImage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "hero" });

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: 72,
          background: "radial-gradient(circle at 30% 0%, #3b2a63 0%, #0b0b0c 60%)",
          color: "#f5f5f4",
        }}
      >
        <div style={{ fontSize: 34, fontWeight: 600, letterSpacing: -1 }}>Nabloki</div>
        <div style={{ display: "flex", flexDirection: "column", fontSize: 72, fontWeight: 700, letterSpacing: -3, lineHeight: 1 }}>
          <span>{t("titleA")}</span>
          <span style={{ color: "#ff7a59", marginTop: 12 }}>{t("titleB")}</span>
        </div>
      </div>
    ),
    size,
  );
}
