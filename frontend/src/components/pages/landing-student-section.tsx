import type { ReactElement } from "react";
import {
  Box,
  Chip,
  Container,
  LinearProgress,
  Paper,
  Stack,
  Typography,
} from "@mui/material";
import CalendarMonthOutlined from "@mui/icons-material/CalendarMonthOutlined";
import CheckCircleOutlineOutlined from "@mui/icons-material/CheckCircleOutlineOutlined";
import DescriptionOutlined from "@mui/icons-material/DescriptionOutlined";
import MenuBookOutlined from "@mui/icons-material/MenuBookOutlined";
import QuizOutlined from "@mui/icons-material/QuizOutlined";
import SchoolOutlined from "@mui/icons-material/SchoolOutlined";

const studentCapabilities: string[] = [
  "Open notes, PDFs and study materials shared by your teachers.",
  "Access question papers, worksheets and practice sets in one place.",
  "Check syllabus topics and see what has been covered in class.",
  "View your daily attendance record anytime.",
  "Learn easily from your phone, tablet or computer.",
];

const studentTabs: { label: string; icon: ReactElement; active?: boolean }[] = [
  { label: "Syllabus", icon: <MenuBookOutlined sx={{ fontSize: 15 }} /> },
  { label: "Attendance", icon: <CalendarMonthOutlined sx={{ fontSize: 15 }} /> },
  { label: "Study Material", icon: <DescriptionOutlined sx={{ fontSize: 15 }} /> },
  { label: "Question Material", icon: <QuizOutlined sx={{ fontSize: 15 }} />, active: true },
];

const sampleMaterials: { title: string; subtitle: string; tag: string; isQuestion?: boolean }[] = [
  {
    title: "Light & Reflection — Practice Set 1",
    subtitle: "15 MCQs & Short Questions · Shared by Mr. Sharma",
    tag: "Question Material",
    isQuestion: true,
  },
  {
    title: "Spherical Mirrors — Revision Sheet",
    subtitle: "8 Questions with Diagrams · Due Friday",
    tag: "Question Material",
    isQuestion: true,
  },
  {
    title: "Chapter 10: Light & Reflection Notes",
    subtitle: "PDF · 12 pages · Study notes",
    tag: "Study Material",
  },
];

/**
 * Dedicated landing page section showing how students access study materials, question sets, syllabus, and attendance.
 */
export function LandingStudentSection(): ReactElement {
  return (
    <Box
      id="students"
      component="section"
      sx={{
        py: { xs: 5, md: 7 },
        background:
          "radial-gradient(ellipse 80% 60% at 20% 50%, rgba(27, 67, 112, 0.045) 0%, rgba(27, 67, 112, 0) 100%)",
      }}
    >
      <Container maxWidth="lg">
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: { xs: "1fr", md: "1.05fr 0.95fr" },
            gap: { xs: 4, md: 5 },
            alignItems: "center",
          }}
        >
          {/* Left: Realistic Preview of Student Classes & Materials Hub */}
          <Paper
            variant="outlined"
            sx={{
              order: { xs: 2, md: 1 },
              borderRadius: "20px",
              overflow: "hidden",
              bgcolor: "background.paper",
              boxShadow: "0 14px 34px rgba(16, 42, 72, 0.07)",
            }}
          >
            {/* Header Bar */}
            <Box
              sx={{
                px: { xs: 2.25, sm: 3 },
                py: 2,
                color: "common.white",
                background: "linear-gradient(135deg, #102A48 0%, #1B4370 100%)",
              }}
            >
              <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={1}>
                <Box>
                  <Typography variant="caption" sx={{ color: "#B8EDF5", display: "block" }}>
                    My Classes · Physics
                  </Typography>
                  <Typography variant="subtitle1" fontWeight={700}>
                    Grade 10 · Science Batch A
                  </Typography>
                </Box>
                <Chip
                  label="Student View"
                  size="small"
                  sx={{ bgcolor: "rgba(86, 176, 190, 0.22)", color: "#B8EDF5" }}
                />
              </Stack>
            </Box>

            {/* Subject Tabs Strip (mirrors StudentClassesPage) */}
            <Box
              sx={{
                px: { xs: 1.5, sm: 2.5 },
                pt: 1.5,
                borderBottom: "1px solid",
                borderColor: "divider",
                bgcolor: "background.default",
                display: "flex",
                gap: 0.75,
                overflowX: "auto",
              }}
            >
              {studentTabs.map((tab) => (
                <Stack
                  key={tab.label}
                  direction="row"
                  alignItems="center"
                  spacing={0.75}
                  sx={{
                    px: 1.5,
                    py: 1,
                    borderBottom: "2px solid",
                    borderColor: tab.active ? "primary.main" : "transparent",
                    color: tab.active ? "primary.main" : "text.secondary",
                    whiteSpace: "nowrap",
                    flexShrink: 0,
                  }}
                >
                  {tab.icon}
                  <Typography variant="caption" fontWeight={tab.active ? 700 : 600}>
                    {tab.label}
                  </Typography>
                </Stack>
              ))}
            </Box>

            {/* Tab Content Preview */}
            <Box sx={{ p: { xs: 2, sm: 2.75 } }}>
              <Stack spacing={1.5}>
                {sampleMaterials.map((item) => (
                  <Paper
                    key={item.title}
                    variant="outlined"
                    sx={{
                      p: 1.75,
                      borderRadius: "12px",
                      bgcolor: item.isQuestion ? "rgba(46, 138, 153, 0.04)" : "background.default",
                      borderColor: item.isQuestion ? "rgba(46, 138, 153, 0.25)" : "divider",
                    }}
                  >
                    <Stack
                      direction={{ xs: "column", sm: "row" }}
                      justifyContent="space-between"
                      alignItems={{ xs: "flex-start", sm: "center" }}
                      spacing={1}
                    >
                      <Stack direction="row" spacing={1.25} alignItems="flex-start" sx={{ minWidth: 0 }}>
                        <Box
                          sx={{
                            width: 34,
                            height: 34,
                            borderRadius: "9px",
                            bgcolor: item.isQuestion ? "info.light" : "rgba(27, 67, 112, 0.08)",
                            color: item.isQuestion ? "secondary.dark" : "primary.main",
                            display: "grid",
                            placeItems: "center",
                            flexShrink: 0,
                            mt: 0.25,
                          }}
                        >
                          {item.isQuestion ? <QuizOutlined fontSize="small" /> : <DescriptionOutlined fontSize="small" />}
                        </Box>
                        <Box sx={{ minWidth: 0 }}>
                          <Typography variant="body2" fontWeight={700} sx={{ color: "text.primary" }}>
                            {item.title}
                          </Typography>
                          <Typography variant="caption" sx={{ color: "text.secondary" }}>
                            {item.subtitle}
                          </Typography>
                        </Box>
                      </Stack>
                      <Chip
                        label={item.tag}
                        size="small"
                        sx={{
                          bgcolor: item.isQuestion ? "info.light" : "rgba(15, 23, 42, 0.06)",
                          color: item.isQuestion ? "info.dark" : "text.secondary",
                          flexShrink: 0,
                        }}
                      />
                    </Stack>
                  </Paper>
                ))}

                {/* Compact Progress Footer */}
                <Box
                  sx={{
                    mt: 0.5,
                    p: 1.75,
                    borderRadius: "12px",
                    bgcolor: "background.default",
                    border: "1px solid",
                    borderColor: "divider",
                  }}
                >
                  <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 0.75 }}>
                    <Typography variant="caption" fontWeight={700} sx={{ color: "text.primary" }}>
                      Syllabus Progress · Physics
                    </Typography>
                    <Typography variant="caption" fontWeight={700} sx={{ color: "secondary.dark" }}>
                      6 of 8 topics completed
                    </Typography>
                  </Stack>
                  <LinearProgress
                    variant="determinate"
                    value={75}
                    sx={{
                      height: 7,
                      borderRadius: 4,
                      bgcolor: "rgba(27, 67, 112, 0.1)",
                      "& .MuiLinearProgress-bar": {
                        bgcolor: "secondary.main",
                        borderRadius: 4,
                      },
                    }}
                  />
                </Box>
              </Stack>
            </Box>
          </Paper>

          {/* Right: Explanation & Student Capabilities */}
          <Box sx={{ order: { xs: 1, md: 2 } }}>
            <Chip
              icon={<SchoolOutlined fontSize="small" />}
              label="For Students"
              size="small"
              sx={{
                bgcolor: "rgba(27, 67, 112, 0.08)",
                color: "primary.main",
                mb: 2,
                "& .MuiChip-icon": { color: "primary.main" },
              }}
            />
            <Typography
              variant="h4"
              component="h2"
              sx={{ color: "text.primary", mb: 1.5, fontSize: { xs: "1.65rem", md: "2rem" } }}
            >
              Study. Practise. Stay on track.
            </Typography>
            <Typography variant="body1" sx={{ color: "text.secondary", mb: 3, lineHeight: 1.7 }}>
              Access study materials, question sets, syllabus updates and attendance records from your phone or computer.
            </Typography>

            <Stack spacing={1.5}>
              {studentCapabilities.map((item) => (
                <Stack key={item} direction="row" spacing={1.5} alignItems="flex-start">
                  <CheckCircleOutlineOutlined
                    fontSize="small"
                    sx={{ color: "primary.main", mt: 0.25, flexShrink: 0 }}
                  />
                  <Typography variant="body2" sx={{ color: "text.primary", fontWeight: 500, lineHeight: 1.6 }}>
                    {item}
                  </Typography>
                </Stack>
              ))}
            </Stack>
          </Box>
        </Box>
      </Container>
    </Box>
  );
}
