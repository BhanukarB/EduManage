import type { ReactElement } from "react";
import { Box, Container, Stack, Typography } from "@mui/material";
import EventAvailableOutlined from "@mui/icons-material/EventAvailableOutlined";
import GroupsOutlined from "@mui/icons-material/GroupsOutlined";
import SchoolOutlined from "@mui/icons-material/SchoolOutlined";
import { BrandLockup } from "@/components/layout/brand-logo";
import { LoginForm } from "@/components/auth/login-form";

interface HeroHighlight {
  icon: ReactElement;
  title: string;
  description: string;
}

const heroHighlights: HeroHighlight[] = [
  {
    icon: <GroupsOutlined fontSize="small" />,
    title: "Institute & students on one platform",
    description: "Connect your institute, faculty, and students in a single shared workspace.",
  },
  {
    icon: <EventAvailableOutlined fontSize="small" />,
    title: "Manage attendance & classes",
    description: "Handle daily attendance, class schedules, and sections effortlessly.",
  },
  {
    icon: <SchoolOutlined fontSize="small" />,
    title: "Subjects, assignments & grades",
    description: "Keep coursework, student records, and day-to-day operations organised.",
  },
];

export default function LoginPage(): ReactElement {
  return (
    <Box
      component="main"
      sx={{
        minHeight: "100dvh",
        display: "grid",
        gridTemplateColumns: { xs: "1fr", md: "minmax(420px, 0.95fr) minmax(460px, 1.05fr)" },
        gridTemplateRows: { xs: "auto 1fr", md: "1fr" },
        bgcolor: "background.default",
      }}
    >
      {/* Desktop brand & value panel */}
      <Box
        sx={{
          display: { xs: "none", md: "flex" },
          flexDirection: "column",
          justifyContent: "space-between",
          position: "relative",
          overflow: "hidden",
          p: { md: 6, lg: 8 },
          color: "common.white",
          background: "linear-gradient(145deg, #102A48 0%, #1B4370 58%, #1E626E 100%)",
          "&::before": {
            content: '""',
            position: "absolute",
            top: "-18%",
            right: "-14%",
            width: 420,
            height: 420,
            borderRadius: "50%",
            background: "radial-gradient(circle, rgba(86, 176, 190, 0.24) 0%, rgba(86, 176, 190, 0) 70%)",
            pointerEvents: "none",
          },
          "&::after": {
            content: '""',
            position: "absolute",
            bottom: "-16%",
            left: "-12%",
            width: 360,
            height: 360,
            borderRadius: "50%",
            background: "radial-gradient(circle, rgba(255, 255, 255, 0.12) 0%, rgba(255, 255, 255, 0) 70%)",
            pointerEvents: "none",
          },
        }}
      >
        <Box sx={{ position: "relative", zIndex: 1 }}>
          <BrandLockup size="xl" inverted subtitle="School & Coaching Operations" />
        </Box>

        <Stack spacing={4} sx={{ position: "relative", zIndex: 1, maxWidth: 460, my: 4 }}>
          <Box>
            <Typography variant="h3" component="p" fontWeight={700} sx={{ lineHeight: 1.14, letterSpacing: "-0.02em" }}>
              A clearer view of your classroom.
            </Typography>
            <Typography sx={{ mt: 2, color: "rgba(255, 255, 255, 0.8)", fontSize: "1.05rem", lineHeight: 1.65 }}>
              Bring your institute and students together on one platform to manage attendance, classes, and more.
            </Typography>
          </Box>

          <Stack spacing={1.5}>
            {heroHighlights.map((item) => (
              <Box
                key={item.title}
                sx={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: 1.75,
                  p: 1.75,
                  borderRadius: "12px",
                  bgcolor: "rgba(255, 255, 255, 0.08)",
                  border: "1px solid rgba(255, 255, 255, 0.12)",
                }}
              >
                <Box
                  sx={{
                    width: 34,
                    height: 34,
                    borderRadius: "8px",
                    bgcolor: "rgba(86, 176, 190, 0.22)",
                    color: "secondary.light",
                    display: "grid",
                    placeItems: "center",
                    flexShrink: 0,
                    mt: 0.25,
                  }}
                >
                  {item.icon}
                </Box>
                <Box>
                  <Typography variant="subtitle2" fontWeight={600} sx={{ color: "common.white" }}>
                    {item.title}
                  </Typography>
                  <Typography variant="body2" sx={{ color: "rgba(255, 255, 255, 0.72)", mt: 0.25 }}>
                    {item.description}
                  </Typography>
                </Box>
              </Box>
            ))}
          </Stack>
        </Stack>

        <Typography variant="body2" sx={{ position: "relative", zIndex: 1, color: "rgba(255, 255, 255, 0.68)" }}>
          EdBook · Built for schools and coaching academies
        </Typography>
      </Box>

      {/* Mobile brand header */}
      <Box
        sx={{
          display: { xs: "flex", md: "none" },
          flexDirection: "column",
          alignItems: "center",
          textAlign: "center",
          position: "relative",
          overflow: "hidden",
          pt: 5,
          pb: 7,
          px: 3,
          color: "common.white",
          background: "linear-gradient(145deg, #102A48 0%, #1B4370 60%, #1E626E 100%)",
          "&::before": {
            content: '""',
            position: "absolute",
            top: "-30%",
            right: "-20%",
            width: 240,
            height: 240,
            borderRadius: "50%",
            background: "radial-gradient(circle, rgba(86, 176, 190, 0.26) 0%, rgba(86, 176, 190, 0) 70%)",
            pointerEvents: "none",
          },
        }}
      >
        <Box sx={{ position: "relative", zIndex: 1 }}>
          <BrandLockup size="lg" inverted subtitle="School & Coaching Operations" />
        </Box>
      </Box>

      {/* Sign-in form panel */}
      <Box
        sx={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: { xs: "flex-start", md: "center" },
          px: { xs: 2, sm: 4 },
          pb: { xs: 4, md: 4 },
          pt: { xs: 0, md: 4 },
          mt: { xs: -3.5, md: 0 },
          position: "relative",
          zIndex: 2,
          background: {
            xs: "transparent",
            md: "radial-gradient(circle at top right, rgba(46, 138, 153, 0.06), transparent 45%)",
          },
        }}
      >
        <Container maxWidth={false} sx={{ maxWidth: 440, px: 0 }}>
          <LoginForm />

          <Typography
            variant="caption"
            sx={{
              display: { xs: "block", md: "none" },
              textAlign: "center",
              color: "text.secondary",
              mt: 3,
            }}
          >
            EdBook · Built for schools and coaching academies
          </Typography>
        </Container>
      </Box>
    </Box>
  );
}
