import Link from "next/link";
import type { ReactElement } from "react";
import { Box, Container, Stack, Typography } from "@mui/material";
import ArrowBackOutlined from "@mui/icons-material/ArrowBackOutlined";
import AssignmentOutlined from "@mui/icons-material/AssignmentOutlined";
import AutoStoriesOutlined from "@mui/icons-material/AutoStoriesOutlined";
import EventAvailableOutlined from "@mui/icons-material/EventAvailableOutlined";
import FamilyRestroomOutlined from "@mui/icons-material/FamilyRestroomOutlined";
import MenuBookOutlined from "@mui/icons-material/MenuBookOutlined";
import SchoolOutlined from "@mui/icons-material/SchoolOutlined";
import { BrandLockup } from "@/components/layout/brand-logo";
import { LoginForm } from "@/components/auth/login-form";

interface BackdropMotif {
  icon: ReactElement;
  top?: string;
  bottom?: string;
  left?: string;
  right?: string;
  rotate: string;
}

const backdropMotifs: BackdropMotif[] = [
  { icon: <SchoolOutlined sx={{ fontSize: 56 }} />, top: "4%", left: "6%", rotate: "-12deg" },
  { icon: <MenuBookOutlined sx={{ fontSize: 52 }} />, top: "6%", right: "6%", rotate: "10deg" },
  { icon: <EventAvailableOutlined sx={{ fontSize: 48 }} />, top: "48%", left: "6%", rotate: "8deg" },
  { icon: <AssignmentOutlined sx={{ fontSize: 48 }} />, top: "52%", right: "7%", rotate: "-8deg" },
  { icon: <AutoStoriesOutlined sx={{ fontSize: 54 }} />, bottom: "4%", left: "8%", rotate: "14deg" },
  { icon: <FamilyRestroomOutlined sx={{ fontSize: 52 }} />, bottom: "5%", right: "8%", rotate: "-10deg" },
];

/**
 * Centered sign-in page for EdBook with a subtle classroom-themed backdrop.
 */
export default function LoginPage(): ReactElement {
  return (
    <Box
      component="main"
      sx={{
        minHeight: "100dvh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        position: "relative",
        overflow: "hidden",
        px: { xs: 2, sm: 3 },
        py: { xs: 4, sm: 6 },
        bgcolor: "background.default",
        backgroundImage: [
          "radial-gradient(circle at 18% 18%, rgba(27, 67, 112, 0.15), transparent 45%)",
          "radial-gradient(circle at 82% 82%, rgba(46, 138, 153, 0.16), transparent 46%)",
          "linear-gradient(to right, rgba(27, 67, 112, 0.06) 1px, transparent 1px)",
          "linear-gradient(to bottom, rgba(27, 67, 112, 0.06) 1px, transparent 1px)",
        ].join(", "),
        backgroundSize: "100% 100%, 100% 100%, 36px 36px, 36px 36px",
      }}
    >
      {/* Subtle educational & classroom motifs */}
      <Box
        aria-hidden
        sx={{
          position: "absolute",
          inset: 0,
          pointerEvents: "none",
          zIndex: 0,
        }}
      >
        {backdropMotifs.map((motif, index) => (
          <Box
            key={index}
            sx={{
              position: "absolute",
              top: motif.top,
              bottom: motif.bottom,
              left: motif.left,
              right: motif.right,
              transform: {
                xs: `rotate(${motif.rotate}) scale(0.76)`,
                sm: `rotate(${motif.rotate})`,
              },
              color: index % 2 === 0 ? "primary.main" : "secondary.main",
              opacity: { xs: 0.2, sm: 0.22 },
              bgcolor: "rgba(255, 255, 255, 0.7)",
              p: { xs: 1.5, sm: 2.25 },
              borderRadius: "20px",
              border: "1.5px dashed",
              borderColor: index % 2 === 0 ? "primary.main" : "secondary.main",
              boxShadow: "0 8px 24px rgba(16, 42, 72, 0.06)",
              display: index === 2 || index === 3 ? { xs: "none", md: "grid" } : "grid",
              placeItems: "center",
            }}
          >
            {motif.icon}
          </Box>
        ))}
      </Box>

      <Container maxWidth={false} sx={{ maxWidth: 440, px: 0, position: "relative", zIndex: 1 }}>
        <Stack spacing={3} alignItems="center">
          <Link href="/" style={{ textDecoration: "none", display: "inline-flex" }}>
            <BrandLockup size="lg" subtitle="School & Coaching Operations" />
          </Link>

          <Box sx={{ width: "100%" }}>
            <LoginForm />
          </Box>

          <Stack spacing={1} alignItems="center">
            <Link
              href="/"
              style={{
                textDecoration: "none",
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
              }}
            >
              <ArrowBackOutlined sx={{ fontSize: 16, color: "primary.main" }} />
              <Typography variant="body2" fontWeight={600} sx={{ color: "primary.main" }}>
                Back to home
              </Typography>
            </Link>

            <Typography variant="caption" sx={{ color: "text.secondary", textAlign: "center" }}>
              EdBook · Built for schools and coaching academies
            </Typography>
          </Stack>
        </Stack>
      </Container>
    </Box>
  );
}
