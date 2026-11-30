import Link from "next/link";
import type { ReactElement } from "react";
import {
  Box,
  Button,
  Chip,
  Container,
  Divider,
  LinearProgress,
  Paper,
  Stack,
  Typography,
} from "@mui/material";
import ArrowForwardOutlined from "@mui/icons-material/ArrowForwardOutlined";
import AssignmentOutlined from "@mui/icons-material/AssignmentOutlined";
import BusinessOutlined from "@mui/icons-material/BusinessOutlined";
import CallOutlined from "@mui/icons-material/CallOutlined";
import EventAvailableOutlined from "@mui/icons-material/EventAvailableOutlined";
import FolderCopyOutlined from "@mui/icons-material/FolderCopyOutlined";
import GroupsOutlined from "@mui/icons-material/GroupsOutlined";
import LaptopMacOutlined from "@mui/icons-material/LaptopMacOutlined";
import LoginOutlined from "@mui/icons-material/LoginOutlined";
import MailOutlineOutlined from "@mui/icons-material/MailOutlineOutlined";
import MenuBookOutlined from "@mui/icons-material/MenuBookOutlined";
import SchoolOutlined from "@mui/icons-material/SchoolOutlined";
import TrendingUpOutlined from "@mui/icons-material/TrendingUpOutlined";
import { BrandLockup } from "@/components/layout/brand-logo";
import { LandingRoleTabs } from "@/components/pages/landing-role-tabs";

interface LandingPageProps {
  isAuthenticated: boolean;
}

interface FeatureItem {
  icon: ReactElement;
  title: string;
  description: string;
}

interface WorkflowStep {
  step: string;
  title: string;
  description: string;
}

interface InstituteType {
  title: string;
  description: string;
}

const CONTACT_EMAIL = "support@edbook.in";
const CONTACT_PHONE = "8789309365";

const learningEnvironments: { icon: ReactElement; label: string }[] = [
  { icon: <SchoolOutlined fontSize="small" />, label: "Schools" },
  { icon: <LaptopMacOutlined fontSize="small" />, label: "Coaching Institutes" },
  { icon: <MenuBookOutlined fontSize="small" />, label: "Tuition Centres" },
  { icon: <BusinessOutlined fontSize="small" />, label: "Academies" },
];

const coreFeatures: FeatureItem[] = [
  {
    icon: <GroupsOutlined fontSize="small" />,
    title: "Institute Management",
    description: "Manage classes, branches, teachers and students.",
  },
  {
    icon: <MenuBookOutlined fontSize="small" />,
    title: "Academic Planning",
    description: "Organise syllabus and track teaching progress.",
  },
  {
    icon: <EventAvailableOutlined fontSize="small" />,
    title: "Smart Attendance",
    description: "Record and monitor student attendance.",
  },
  {
    icon: <AssignmentOutlined fontSize="small" />,
    title: "Assignments & Assessments",
    description: "Manage academic tasks and student performance.",
  },
  {
    icon: <FolderCopyOutlined fontSize="small" />,
    title: "Digital Learning",
    description: "Give students access to learning materials.",
  },
  {
    icon: <TrendingUpOutlined fontSize="small" />,
    title: "Guardian Connect",
    description: "Keep guardians informed about academic progress.",
  },
];

const workflowSteps: WorkflowStep[] = [
  {
    step: "01",
    title: "Set up your institute",
    description: "Create your organisation, branches, academic sessions, and subject catalogue in minutes.",
  },
  {
    step: "02",
    title: "Add teachers, students & guardians",
    description: "Assign teachers to classes, enrol students into batches or sections, and link guardian access.",
  },
  {
    step: "03",
    title: "Manage daily academics",
    description: "Take attendance, update syllabi, share materials, and keep students and guardians in sync.",
  },
];

const instituteTypes: InstituteType[] = [
  {
    title: "K-12 Schools",
    description: "Coordinate grade-level sections, subject teachers, daily attendance, and parent visibility.",
  },
  {
    title: "Coaching Academies",
    description: "Run multi-center batches, track syllabus pacing, and keep assignments on schedule.",
  },
  {
    title: "Training & Tuition Centers",
    description: "Centralise study material sharing, student attendance, and batch administration.",
  },
];

/**
 * Public landing page introducing EdBook for educational institutes.
 */
export function LandingPage({ isAuthenticated }: LandingPageProps): ReactElement {
  const primaryHref = isAuthenticated ? "/dashboard" : "/login";
  const primaryLabel = isAuthenticated ? "Go to Dashboard" : "Sign In";

  return (
    <Box sx={{ minHeight: "100dvh", bgcolor: "background.default", color: "text.primary" }}>
      {/* Top Navigation */}
      <Box
        component="header"
        sx={{
          position: "sticky",
          top: 0,
          zIndex: 20,
          bgcolor: "rgba(248, 250, 252, 0.9)",
          backdropFilter: "blur(10px)",
          borderBottom: "1px solid",
          borderColor: "divider",
        }}
      >
        <Container maxWidth="lg">
          <Stack
            direction="row"
            alignItems="center"
            justifyContent="space-between"
            sx={{ py: 1.5, gap: 2 }}
          >
            <Link href="/" style={{ textDecoration: "none", display: "inline-flex" }}>
              <BrandLockup size="sm" />
            </Link>

            <Stack
              direction="row"
              spacing={3}
              alignItems="center"
              sx={{ display: { xs: "none", md: "flex" } }}
            >
              <Typography
                component="a"
                href="#features"
                variant="body2"
                fontWeight={600}
                sx={{ color: "text.secondary", textDecoration: "none", "&:hover": { color: "primary.main" } }}
              >
                Features
              </Typography>
              <Typography
                component="a"
                href="#roles"
                variant="body2"
                fontWeight={600}
                sx={{ color: "text.secondary", textDecoration: "none", "&:hover": { color: "primary.main" } }}
              >
                Who It&apos;s For
              </Typography>
              <Typography
                component="a"
                href="#how-it-works"
                variant="body2"
                fontWeight={600}
                sx={{ color: "text.secondary", textDecoration: "none", "&:hover": { color: "primary.main" } }}
              >
                How It Works
              </Typography>
              <Typography
                component="a"
                href="#contact"
                variant="body2"
                fontWeight={600}
                sx={{ color: "text.secondary", textDecoration: "none", "&:hover": { color: "primary.main" } }}
              >
                Contact
              </Typography>
            </Stack>

            <Stack direction="row" spacing={1.25} alignItems="center">
              <Button
                component="a"
                href="#contact"
                variant="outlined"
                color="primary"
                sx={{ display: { xs: "none", sm: "inline-flex" } }}
              >
                Contact Us
              </Button>
              <Link href={primaryHref} style={{ textDecoration: "none" }}>
                <Button
                  component="span"
                  variant="contained"
                  color="primary"
                  startIcon={<LoginOutlined fontSize="small" />}
                >
                  {primaryLabel}
                </Button>
              </Link>
            </Stack>
          </Stack>
        </Container>
      </Box>

      {/* Hero Section */}
      <Box
        component="section"
        sx={{
          position: "relative",
          overflow: "hidden",
          color: "common.white",
          py: { xs: 7, md: 10 },
          background: "linear-gradient(145deg, #102A48 0%, #1B4370 58%, #1E626E 100%)",
          "&::before": {
            content: '""',
            position: "absolute",
            top: "-18%",
            right: "-10%",
            width: 460,
            height: 460,
            borderRadius: "50%",
            background: "radial-gradient(circle, rgba(86, 176, 190, 0.24) 0%, rgba(86, 176, 190, 0) 70%)",
            pointerEvents: "none",
          },
          "&::after": {
            content: '""',
            position: "absolute",
            bottom: "-20%",
            left: "-8%",
            width: 380,
            height: 380,
            borderRadius: "50%",
            background: "radial-gradient(circle, rgba(255, 255, 255, 0.12) 0%, rgba(255, 255, 255, 0) 70%)",
            pointerEvents: "none",
          },
        }}
      >
        <Container maxWidth="lg" sx={{ position: "relative", zIndex: 1 }}>
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: { xs: "1fr", md: "1.1fr 0.9fr" },
              gap: { xs: 5, md: 6 },
              alignItems: "center",
            }}
          >
            <Box>
              <Box
                sx={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 1,
                  px: 1.5,
                  py: 0.65,
                  borderRadius: "999px",
                  bgcolor: "rgba(255, 255, 255, 0.1)",
                  border: "1px solid rgba(255, 255, 255, 0.18)",
                  mb: 2.5,
                }}
              >
                <SchoolOutlined sx={{ color: "#56B0BE", fontSize: 18 }} />
                <Typography variant="caption" fontWeight={600} sx={{ color: "common.white", letterSpacing: "0.02em" }}>
                  Built for Schools &amp; Coaching Academies
                </Typography>
              </Box>

              <Typography
                variant="h2"
                component="h1"
                sx={{
                  fontWeight: 800,
                  fontSize: { xs: "2.15rem", sm: "2.75rem", md: "3.25rem" },
                  lineHeight: 1.12,
                  letterSpacing: "-0.025em",
                }}
              >
                Manage smarter. Teach better. Learn together.
              </Typography>

              <Typography
                sx={{
                  mt: 2.5,
                  fontSize: { xs: "1rem", md: "1.1rem" },
                  lineHeight: 1.65,
                  color: "rgba(255, 255, 255, 0.82)",
                  maxWidth: 540,
                }}
              >
                Helping educational institutes stay organised, teachers focus on teaching, students learn better and guardians stay informed.
              </Typography>

              <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} sx={{ mt: 4 }}>
                <Link href={primaryHref} style={{ textDecoration: "none" }}>
                  <Button
                    component="span"
                    variant="contained"
                    size="large"
                    endIcon={<ArrowForwardOutlined />}
                    sx={{
                      bgcolor: "secondary.light",
                      color: "#0F2640",
                      fontWeight: 700,
                      px: 3,
                      py: 1.25,
                      "&:hover": { bgcolor: "#72C3D0" },
                    }}
                  >
                    {isAuthenticated ? "Open Workspace" : "Sign In to Workspace"}
                  </Button>
                </Link>
                <Button
                  component="a"
                  href="#features"
                  variant="outlined"
                  size="large"
                  sx={{
                    color: "common.white",
                    borderColor: "rgba(255, 255, 255, 0.35)",
                    px: 3,
                    py: 1.25,
                    "&:hover": {
                      borderColor: "common.white",
                      bgcolor: "rgba(255, 255, 255, 0.08)",
                    },
                  }}
                >
                  Explore Features
                </Button>
              </Stack>
            </Box>

            {/* Classroom Snapshot Preview Card */}
            <Paper
              sx={{
                p: 3,
                borderRadius: "20px",
                bgcolor: "rgba(255, 255, 255, 0.1)",
                border: "1px solid rgba(255, 255, 255, 0.18)",
                backdropFilter: "blur(12px)",
                color: "common.white",
              }}
            >
              <Stack spacing={2.25}>
                <Stack direction="row" justifyContent="space-between" alignItems="center">
                  <Box>
                    <Typography variant="overline" sx={{ color: "rgba(255, 255, 255, 0.72)" }}>
                      Classroom Snapshot
                    </Typography>
                    <Typography variant="h6" fontWeight={700}>
                      Grade 10 · Science Batch A
                    </Typography>
                  </Box>
                  <Chip
                    label="Active Session"
                    size="small"
                    sx={{ bgcolor: "rgba(86, 176, 190, 0.24)", color: "#B8EDF5" }}
                  />
                </Stack>

                <Box
                  sx={{
                    p: 2,
                    borderRadius: "12px",
                    bgcolor: "rgba(16, 42, 72, 0.45)",
                    border: "1px solid rgba(255, 255, 255, 0.1)",
                  }}
                >
                  <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
                    <Typography variant="body2" sx={{ color: "rgba(255, 255, 255, 0.8)" }}>
                      Syllabus Coverage · Physics
                    </Typography>
                    <Typography variant="body2" fontWeight={700}>
                      78%
                    </Typography>
                  </Stack>
                  <LinearProgress
                    variant="determinate"
                    value={78}
                    sx={{
                      height: 8,
                      borderRadius: 4,
                      bgcolor: "rgba(255, 255, 255, 0.14)",
                      "& .MuiLinearProgress-bar": {
                        bgcolor: "#56B0BE",
                        borderRadius: 4,
                      },
                    }}
                  />
                </Box>

                <Box
                  sx={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: 1.5,
                  }}
                >
                  <Box
                    sx={{
                      p: 2,
                      borderRadius: "12px",
                      bgcolor: "rgba(255, 255, 255, 0.08)",
                      border: "1px solid rgba(255, 255, 255, 0.1)",
                    }}
                  >
                    <Typography variant="caption" sx={{ color: "rgba(255, 255, 255, 0.7)" }}>
                      Today&apos;s Attendance
                    </Typography>
                    <Typography variant="h5" fontWeight={700} sx={{ mt: 0.5 }}>
                      94%
                    </Typography>
                    <Typography variant="caption" sx={{ color: "#B8EDF5" }}>
                      32 of 34 present
                    </Typography>
                  </Box>
                  <Box
                    sx={{
                      p: 2,
                      borderRadius: "12px",
                      bgcolor: "rgba(255, 255, 255, 0.08)",
                      border: "1px solid rgba(255, 255, 255, 0.1)",
                    }}
                  >
                    <Typography variant="caption" sx={{ color: "rgba(255, 255, 255, 0.7)" }}>
                      Assignments &amp; Notes
                    </Typography>
                    <Typography variant="h5" fontWeight={700} sx={{ mt: 0.5 }}>
                      12 Shared
                    </Typography>
                    <Typography variant="caption" sx={{ color: "#B8EDF5" }}>
                      Guardian view synced
                    </Typography>
                  </Box>
                </Box>
              </Stack>
            </Paper>
          </Box>
        </Container>
      </Box>

      {/* Built For Every Learning Environment Strip */}
      <Box
        component="section"
        sx={{
          py: { xs: 4, md: 5 },
          bgcolor: "rgba(27, 67, 112, 0.04)",
          borderBottom: "1px solid",
          borderColor: "divider",
        }}
      >
        <Container maxWidth="lg">
          <Typography
            variant="overline"
            component="p"
            sx={{
              display: "block",
              textAlign: "center",
              color: "text.secondary",
              letterSpacing: "0.1em",
              mb: 3,
            }}
          >
            BUILT FOR EVERY LEARNING ENVIRONMENT
          </Typography>
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: { xs: "repeat(2, 1fr)", sm: "repeat(4, 1fr)" },
              gap: 3,
              maxWidth: 900,
              mx: "auto",
            }}
          >
            {learningEnvironments.map((env) => (
              <Stack key={env.label} spacing={1} alignItems="center" textAlign="center">
                <Box
                  sx={{
                    width: 44,
                    height: 44,
                    borderRadius: "12px",
                    bgcolor: "background.paper",
                    border: "1px solid",
                    borderColor: "divider",
                    color: "primary.main",
                    display: "grid",
                    placeItems: "center",
                  }}
                >
                  {env.icon}
                </Box>
                <Typography variant="body2" fontWeight={600} sx={{ color: "text.primary" }}>
                  {env.label}
                </Typography>
              </Stack>
            ))}
          </Box>
        </Container>
      </Box>

      {/* Core Features Section */}
      <Box id="features" component="section" sx={{ py: { xs: 7, md: 10 } }}>
        <Container maxWidth="lg">
          <Stack spacing={1.5} alignItems="center" textAlign="center" sx={{ mb: 5 }}>
            <Typography variant="h4" component="h2" sx={{ maxWidth: 620 }}>
              Everything your institute needs.
            </Typography>
          </Stack>

          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: { xs: "1fr", md: "repeat(2, 1fr)" },
              gap: 2.5,
              maxWidth: 960,
              mx: "auto",
            }}
          >
            {coreFeatures.map((feature) => (
              <Paper
                key={feature.title}
                variant="outlined"
                sx={{
                  p: 3,
                  borderRadius: "16px",
                  bgcolor: "background.paper",
                  transition: "border-color 0.2s ease, box-shadow 0.2s ease",
                  "&:hover": {
                    borderColor: "secondary.light",
                    boxShadow: "0 10px 28px rgba(16, 42, 72, 0.06)",
                  },
                }}
              >
                <Box
                  sx={{
                    width: 42,
                    height: 42,
                    borderRadius: "10px",
                    bgcolor: "info.light",
                    color: "primary.main",
                    display: "grid",
                    placeItems: "center",
                    mb: 2,
                  }}
                >
                  {feature.icon}
                </Box>
                <Typography variant="h6" component="h3" sx={{ mb: 1 }}>
                  {feature.title}
                </Typography>
                <Typography variant="body2" sx={{ color: "text.secondary", lineHeight: 1.65 }}>
                  {feature.description}
                </Typography>
              </Paper>
            ))}
          </Box>
        </Container>
      </Box>

      {/* Role-Based Value Section */}
      <Box
        id="roles"
        component="section"
        sx={{
          py: { xs: 7, md: 10 },
          bgcolor: "rgba(27, 67, 112, 0.03)",
          borderTop: "1px solid",
          borderBottom: "1px solid",
          borderColor: "divider",
        }}
      >
        <Container maxWidth="lg">
          <Stack spacing={1.5} alignItems="center" textAlign="center" sx={{ mb: 5 }}>
            <Typography variant="h4" component="h2">
              One platform. Everyone connected.
            </Typography>
            <Typography variant="body1" sx={{ color: "text.secondary", maxWidth: 620 }}>
              Click any role in the diagram or tabs below to see how EdBook connects every member of your institute.
            </Typography>
          </Stack>

          <LandingRoleTabs />
        </Container>
      </Box>

      {/* How It Works & Institute Types */}
      <Box id="how-it-works" component="section" sx={{ py: { xs: 7, md: 10 } }}>
        <Container maxWidth="lg">
          <Stack spacing={1.5} alignItems="center" textAlign="center" sx={{ mb: 6 }}>
            <Typography variant="overline" sx={{ color: "secondary.main" }}>
              How It Works
            </Typography>
            <Typography variant="h4" component="h2">
              Get your institute up and running in three steps
            </Typography>
          </Stack>

          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: { xs: "1fr", md: "repeat(3, 1fr)" },
              gap: 3,
              mb: 8,
            }}
          >
            {workflowSteps.map((item) => (
              <Paper
                key={item.step}
                variant="outlined"
                sx={{ p: 3.5, borderRadius: "16px", bgcolor: "background.paper" }}
              >
                <Typography
                  variant="h5"
                  component="p"
                  sx={{ color: "secondary.main", fontWeight: 800, mb: 1.5 }}
                >
                  {item.step}
                </Typography>
                <Typography variant="h6" component="h3" sx={{ mb: 1 }}>
                  {item.title}
                </Typography>
                <Typography variant="body2" sx={{ color: "text.secondary", lineHeight: 1.65 }}>
                  {item.description}
                </Typography>
              </Paper>
            ))}
          </Box>

          <Paper
            variant="outlined"
            sx={{
              p: { xs: 3, md: 4 },
              borderRadius: "20px",
              bgcolor: "background.paper",
            }}
          >
            <Typography variant="overline" sx={{ color: "secondary.main" }}>
              Who Uses EdBook
            </Typography>
            <Box
              sx={{
                display: "grid",
                gridTemplateColumns: { xs: "1fr", md: "repeat(3, 1fr)" },
                gap: 3,
                mt: 2,
              }}
            >
              {instituteTypes.map((inst) => (
                <Box key={inst.title}>
                  <Typography variant="subtitle1" fontWeight={700} sx={{ mb: 0.75 }}>
                    {inst.title}
                  </Typography>
                  <Typography variant="body2" sx={{ color: "text.secondary", lineHeight: 1.6 }}>
                    {inst.description}
                  </Typography>
                </Box>
              ))}
            </Box>
          </Paper>
        </Container>
      </Box>

      {/* Contact / Onboarding CTA Banner */}
      <Box id="contact" component="section" sx={{ pb: { xs: 7, md: 10 } }}>
        <Container maxWidth="lg">
          <Paper
            sx={{
              p: { xs: 3.5, md: 6 },
              borderRadius: "24px",
              color: "common.white",
              background: "linear-gradient(135deg, #102A48 0%, #1B4370 60%, #1E626E 100%)",
            }}
          >
            <Box
              sx={{
                display: "grid",
                gridTemplateColumns: { xs: "1fr", md: "1.15fr 0.85fr" },
                gap: 4,
                alignItems: "center",
              }}
            >
              <Box>
                <Typography variant="overline" sx={{ color: "#B8EDF5" }}>
                  Get In Touch
                </Typography>
                <Typography variant="h4" component="h2" sx={{ mt: 0.75, mb: 1.5, color: "common.white" }}>
                  Ready to bring EdBook to your institute?
                </Typography>
                <Typography variant="body1" sx={{ color: "rgba(255, 255, 255, 0.82)", maxWidth: 500 }}>
                  Reach out for onboarding, a walkthrough, or support. Already have an account? Sign in to access your
                  workspace.
                </Typography>
              </Box>

              <Stack spacing={2}>
                <Button
                  component="a"
                  href={`mailto:${CONTACT_EMAIL}`}
                  variant="contained"
                  startIcon={<MailOutlineOutlined />}
                  sx={{
                    bgcolor: "common.white",
                    color: "primary.dark",
                    justifyContent: "flex-start",
                    px: 2.5,
                    py: 1.4,
                    "&:hover": { bgcolor: "rgba(255, 255, 255, 0.92)" },
                  }}
                >
                  {CONTACT_EMAIL}
                </Button>
                <Button
                  component="a"
                  href={`tel:${CONTACT_PHONE}`}
                  variant="outlined"
                  startIcon={<CallOutlined />}
                  sx={{
                    color: "common.white",
                    borderColor: "rgba(255, 255, 255, 0.35)",
                    justifyContent: "flex-start",
                    px: 2.5,
                    py: 1.4,
                    "&:hover": {
                      borderColor: "common.white",
                      bgcolor: "rgba(255, 255, 255, 0.1)",
                    },
                  }}
                >
                  {CONTACT_PHONE}
                </Button>
                <Link href={primaryHref} style={{ textDecoration: "none" }}>
                  <Button
                    component="span"
                    fullWidth
                    variant="contained"
                    endIcon={<ArrowForwardOutlined />}
                    sx={{
                      bgcolor: "secondary.light",
                      color: "#0F2640",
                      fontWeight: 700,
                      py: 1.3,
                      "&:hover": { bgcolor: "#72C3D0" },
                    }}
                  >
                    {isAuthenticated ? "Go to Dashboard" : "Sign In to Workspace"}
                  </Button>
                </Link>
              </Stack>
            </Box>
          </Paper>
        </Container>
      </Box>

      {/* Footer */}
      <Divider />
      <Box component="footer" sx={{ py: 4, bgcolor: "background.paper" }}>
        <Container maxWidth="lg">
          <Stack
            direction={{ xs: "column", md: "row" }}
            justifyContent="space-between"
            alignItems={{ xs: "flex-start", md: "center" }}
            spacing={2.5}
          >
            <Stack spacing={0.75}>
              <BrandLockup size="sm" />
              <Typography variant="body2" sx={{ color: "text.secondary" }}>
                School &amp; Coaching Operations · Classes, Attendance, Syllabus &amp; Guardian Access
              </Typography>
            </Stack>

            <Stack
              direction={{ xs: "column", sm: "row" }}
              spacing={{ xs: 1, sm: 3 }}
              alignItems={{ xs: "flex-start", sm: "center" }}
            >
              <Typography
                component="a"
                href={`mailto:${CONTACT_EMAIL}`}
                variant="body2"
                sx={{ color: "text.secondary", textDecoration: "none", "&:hover": { color: "primary.main" } }}
              >
                {CONTACT_EMAIL}
              </Typography>
              <Typography
                component="a"
                href={`tel:${CONTACT_PHONE}`}
                variant="body2"
                sx={{ color: "text.secondary", textDecoration: "none", "&:hover": { color: "primary.main" } }}
              >
                {CONTACT_PHONE}
              </Typography>
              <Link href={primaryHref} style={{ textDecoration: "none" }}>
                <Typography
                  component="span"
                  variant="body2"
                  fontWeight={600}
                  sx={{ color: "primary.main" }}
                >
                  {primaryLabel}
                </Typography>
              </Link>
            </Stack>
          </Stack>
        </Container>
      </Box>
    </Box>
  );
}
