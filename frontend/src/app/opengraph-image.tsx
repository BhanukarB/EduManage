import { ImageResponse } from "next/og";

export const alt = "EdBook — School & Coaching Management with AI Teaching Assistant";

export const size = {
  width: 1200,
  height: 630,
};

export const contentType = "image/png";

/**
 * Generates the branded 1200x630 Open Graph preview image for EdBook.
 */
export default function OpenGraphImage(): ImageResponse {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px 72px",
          background: "linear-gradient(135deg, #102A48 0%, #1B4370 50%, #2E8A99 100%)",
          color: "#FFFFFF",
          fontFamily: "sans-serif",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "16px",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "10px 20px",
              borderRadius: "999px",
              background: "rgba(255, 255, 255, 0.12)",
              border: "1px solid rgba(255, 255, 255, 0.25)",
              fontSize: "22px",
              fontWeight: 600,
              color: "#B8EDF5",
            }}
          >
            Education Management &amp; Learning Platform
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "18px", maxWidth: "960px" }}>
          <div
            style={{
              fontSize: "64px",
              fontWeight: 800,
              lineHeight: 1.1,
              letterSpacing: "-0.025em",
            }}
          >
            Manage smarter. Teach better. Learn together.
          </div>
          <div
            style={{
              fontSize: "34px",
              fontWeight: 700,
              color: "#B8EDF5",
            }}
          >
            Because AI is your assistant.
          </div>
          <div
            style={{
              fontSize: "26px",
              lineHeight: 1.45,
              color: "rgba(255, 255, 255, 0.86)",
            }}
          >
            Manage your institute, prepare questions with AI, share study materials and keep parents informed.
          </div>
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            borderTop: "1px solid rgba(255, 255, 255, 0.2)",
            paddingTop: "24px",
            fontSize: "24px",
            color: "#B8EDF5",
          }}
        >
          <div style={{ display: "flex", fontWeight: 800, fontSize: "34px", color: "#FFFFFF" }}>
            edbook.in
          </div>
          <div style={{ display: "flex", gap: "24px" }}>
            <span>Institute Management</span>
            <span>·</span>
            <span>AI Teaching Assistant</span>
            <span>·</span>
            <span>Study &amp; Question Materials</span>
          </div>
        </div>
      </div>
    ),
    {
      ...size,
    }
  );
}
