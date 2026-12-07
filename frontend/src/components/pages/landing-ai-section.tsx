import type { ReactElement } from "react";
import {
  Box,
  Chip,
  Container,
  Divider,
  Paper,
  Stack,
  Typography,
} from "@mui/material";
import ArrowForwardOutlined from "@mui/icons-material/ArrowForwardOutlined";
import AutoAwesomeOutlined from "@mui/icons-material/AutoAwesomeOutlined";
import CheckCircleOutlineOutlined from "@mui/icons-material/CheckCircleOutlineOutlined";
import ContentCopyOutlined from "@mui/icons-material/ContentCopyOutlined";
import DescriptionOutlined from "@mui/icons-material/DescriptionOutlined";
import EditOutlined from "@mui/icons-material/EditOutlined";
import FactCheckOutlined from "@mui/icons-material/FactCheckOutlined";
import MenuBookOutlined from "@mui/icons-material/MenuBookOutlined";
import UploadFileOutlined from "@mui/icons-material/UploadFileOutlined";

const aiBenefits: string[] = [
  "Generate questions directly from your uploaded PDFs, notes and slides.",
  "Create questions and answers for specific chapters or topics.",
  "Pick question types like MCQs, True/False, Short Answer and Numerical.",
  "Review, edit and verify every AI-generated question before using it.",
  "Save and reuse questions from your Question Bank anytime.",
];

const workflowSteps: { icon: ReactElement; label: string }[] = [
  { icon: <UploadFileOutlined fontSize="small" />, label: "Upload Study Material" },
  { icon: <AutoAwesomeOutlined fontSize="small" />, label: "Generate Questions with AI" },
  { icon: <FactCheckOutlined fontSize="small" />, label: "Review & Edit Questions" },
  { icon: <MenuBookOutlined fontSize="small" />, label: "Reuse in Your Classes" },
];

const sampleOptions: { letter: string; text: string; isCorrect?: boolean }[] = [
  { letter: "A", text: "Concave mirror" },
  { letter: "B", text: "Convex mirror", isCorrect: true },
  { letter: "C", text: "Plane mirror" },
  { letter: "D", text: "Cylindrical mirror" },
];

/**
 * Dedicated landing page section showcasing EdBook's AI Teaching Assistant for teachers.
 */
export function LandingAiSection(): ReactElement {
  return (
    <Box
      id="ai-assistant"
      component="section"
      sx={{
        py: { xs: 5, md: 7 },
        bgcolor: "background.paper",
        borderTop: "1px solid",
        borderBottom: "1px solid",
        borderColor: "divider",
      }}
    >
      <Container maxWidth="lg">
        {/* Workflow Strip */}
        <Box
          sx={{
            mb: { xs: 4, md: 5 },
            p: { xs: 2, sm: 2.5 },
            borderRadius: "16px",
            bgcolor: "background.default",
            border: "1px solid",
            borderColor: "divider",
          }}
        >
          <Stack
            direction={{ xs: "column", md: "row" }}
            spacing={{ xs: 1.5, md: 1.25 }}
            alignItems={{ xs: "stretch", md: "center" }}
            justifyContent="space-between"
          >
            {workflowSteps.map((step, index) => (
              <Stack
                key={step.label}
                direction={{ xs: "row", md: "row" }}
                alignItems="center"
                spacing={1.25}
                sx={{ flex: 1, minWidth: 0 }}
              >
                <Stack
                  direction="row"
                  alignItems="center"
                  spacing={1.25}
                  sx={{
                    flex: 1,
                    p: 1.25,
                    borderRadius: "12px",
                    bgcolor: "background.paper",
                    border: "1px solid",
                    borderColor: "divider",
                  }}
                >
                  <Box
                    sx={{
                      width: 34,
                      height: 34,
                      borderRadius: "9px",
                      bgcolor: index === 1 ? "rgba(46, 138, 153, 0.14)" : "info.light",
                      color: index === 1 ? "secondary.dark" : "primary.main",
                      display: "grid",
                      placeItems: "center",
                      flexShrink: 0,
                    }}
                  >
                    {step.icon}
                  </Box>
                  <Typography variant="body2" fontWeight={600} sx={{ color: "text.primary" }}>
                    {step.label}
                  </Typography>
                </Stack>
                {index < workflowSteps.length - 1 && (
                  <ArrowForwardOutlined
                    fontSize="small"
                    sx={{
                      color: "secondary.main",
                      display: { xs: "none", md: "block" },
                      flexShrink: 0,
                    }}
                  />
                )}
              </Stack>
            ))}
          </Stack>
        </Box>

        {/* Main Content + Preview */}
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: { xs: "1fr", md: "0.95fr 1.05fr" },
            gap: { xs: 4, md: 5 },
            alignItems: "center",
          }}
        >
          {/* Left: Explanation & Practical Benefits */}
          <Box>
            <Chip
              icon={<AutoAwesomeOutlined fontSize="small" />}
              label="For Teachers · Your AI Teaching Assistant"
              size="small"
              sx={{
                bgcolor: "info.light",
                color: "info.dark",
                mb: 2,
                "& .MuiChip-icon": { color: "secondary.main" },
              }}
            />
            <Typography
              variant="h4"
              component="h2"
              sx={{ color: "text.primary", mb: 1.5, fontSize: { xs: "1.65rem", md: "2rem" } }}
            >
              Less time preparing. More time teaching.
            </Typography>
            <Typography variant="body1" sx={{ color: "text.secondary", mb: 3, lineHeight: 1.7 }}>
              Upload your study materials and let AI help you prepare questions, answers and practice sets. You decide
              what your students learn.
            </Typography>

            <Stack spacing={1.5}>
              {aiBenefits.map((benefit) => (
                <Stack key={benefit} direction="row" spacing={1.5} alignItems="flex-start">
                  <CheckCircleOutlineOutlined
                    fontSize="small"
                    sx={{ color: "secondary.main", mt: 0.25, flexShrink: 0 }}
                  />
                  <Typography variant="body2" sx={{ color: "text.primary", fontWeight: 500, lineHeight: 1.6 }}>
                    {benefit}
                  </Typography>
                </Stack>
              ))}
            </Stack>
          </Box>

          {/* Right: Laptop & Phone Preview of AI Teaching Assistant */}
          <Box
            sx={{
              position: "relative",
              pb: { xs: 2.5, sm: 4 },
              pr: { xs: 1.5, sm: 5 },
            }}
          >
            {/* Laptop Frame (Landscape 16:10 proportion) */}
            <Box sx={{ px: { xs: 1, sm: 1.5 } }}>
              {/* Laptop Lid / Screen */}
              <Box
                sx={{
                  bgcolor: "#102A48",
                  borderRadius: "14px 14px 4px 4px",
                  p: { xs: 0.75, sm: 1.25 },
                  pt: { xs: 1.4, sm: 2 },
                  position: "relative",
                  boxShadow: "0 18px 40px rgba(16, 42, 72, 0.16)",
                }}
              >
                {/* Webcam dot */}
                <Box
                  aria-hidden
                  sx={{
                    position: "absolute",
                    top: { xs: 5, sm: 7 },
                    left: "50%",
                    transform: "translateX(-50%)",
                    width: 5,
                    height: 5,
                    borderRadius: "50%",
                    bgcolor: "rgba(184, 237, 245, 0.45)",
                  }}
                />

                {/* Laptop Screen Content */}
                <Box
                  sx={{
                    bgcolor: "background.default",
                    borderRadius: "8px",
                    p: { xs: 0.85, sm: 1.5 },
                  }}
                >
                  <Stack spacing={{ xs: 0.75, sm: 1.15 }}>
                    {/* Compact Top Bar: AI Teaching Assistant + Document + Chips */}
                    <Paper
                      variant="outlined"
                      sx={{
                        p: { xs: 0.85, sm: 1.25 },
                        borderRadius: "10px",
                        bgcolor: "background.paper",
                      }}
                    >
                      <Stack
                        direction="row"
                        flexWrap="wrap"
                        alignItems="center"
                        justifyContent="space-between"
                        gap={0.5}
                        sx={{ mb: { xs: 0.45, sm: 0.65 } }}
                      >
                        <Stack direction="row" alignItems="center" spacing={0.6}>
                          <AutoAwesomeOutlined sx={{ fontSize: { xs: 14, sm: 16 }, color: "secondary.main" }} />
                          <Typography
                            variant="caption"
                            fontWeight={700}
                            sx={{ color: "text.primary", fontSize: { xs: "0.7rem", sm: "0.8rem" } }}
                          >
                            AI Teaching Assistant
                          </Typography>
                          <Chip
                            label="Ready"
                            size="small"
                            sx={{
                              bgcolor: "success.light",
                              color: "success.dark",
                              height: { xs: 18, sm: 20 },
                              fontSize: { xs: "0.6rem", sm: "0.68rem" },
                            }}
                          />
                        </Stack>
                        <Stack
                          direction="row"
                          alignItems="center"
                          spacing={0.5}
                          sx={{ minWidth: 0, display: { xs: "none", sm: "flex" } }}
                        >
                          <DescriptionOutlined sx={{ fontSize: 15, color: "primary.main", flexShrink: 0 }} />
                          <Typography variant="caption" fontWeight={600} sx={{ color: "text.secondary" }} noWrap>
                            Physics : Light &amp; Reflection
                          </Typography>
                        </Stack>
                      </Stack>

                      <Stack direction="row" flexWrap="wrap" useFlexGap spacing={0.5}>
                        <Chip
                          label="Topic: Spherical Mirrors"
                          size="small"
                          variant="outlined"
                          sx={{ height: { xs: 19, sm: 22 }, fontSize: { xs: "0.6rem", sm: "0.68rem" } }}
                        />
                        <Chip
                          label="MCQ"
                          size="small"
                          variant="outlined"
                          sx={{ height: { xs: 19, sm: 22 }, fontSize: { xs: "0.6rem", sm: "0.68rem" } }}
                        />
                        <Chip
                          label="10 Questions"
                          size="small"
                          variant="outlined"
                          sx={{ height: { xs: 19, sm: 22 }, fontSize: { xs: "0.6rem", sm: "0.68rem" } }}
                        />
                      </Stack>
                    </Paper>

                    {/* Sample AI Question Card (compact landscape layout) */}
                    <Paper
                      variant="outlined"
                      sx={{
                        p: { xs: 0.9, sm: 1.5 },
                        borderRadius: "10px",
                        bgcolor: "background.paper",
                        borderColor: "rgba(46, 138, 153, 0.35)",
                      }}
                    >
                      <Stack spacing={{ xs: 0.7, sm: 1 }}>
                        <Stack direction="row" spacing={{ xs: 0.85, sm: 1.15 }} alignItems="flex-start">
                          <Box
                            sx={{
                              minWidth: { xs: 22, sm: 26 },
                              height: { xs: 22, sm: 26 },
                              borderRadius: "7px",
                              bgcolor: "rgba(27, 67, 112, 0.08)",
                              color: "primary.main",
                              display: "grid",
                              placeItems: "center",
                              fontWeight: 700,
                              fontSize: { xs: "0.7rem", sm: "0.78rem" },
                              flexShrink: 0,
                            }}
                          >
                            1
                          </Box>
                          <Box sx={{ flex: 1, minWidth: 0 }}>
                            <Typography
                              variant="body2"
                              fontWeight={600}
                              sx={{
                                color: "text.primary",
                                lineHeight: 1.35,
                                fontSize: { xs: "0.72rem", sm: "0.82rem" },
                              }}
                            >
                              Which type of mirror is used as a rear-view mirror in vehicles to see traffic behind?
                            </Typography>
                            <Stack direction="row" flexWrap="wrap" useFlexGap spacing={0.5} sx={{ mt: 0.5 }}>
                              <Chip
                                size="small"
                                icon={<CheckCircleOutlineOutlined />}
                                label="Verified"
                                sx={{
                                  bgcolor: "success.light",
                                  color: "success.dark",
                                  "& .MuiChip-icon": { color: "success.dark", fontSize: 12 },
                                  height: { xs: 18, sm: 20 },
                                  fontSize: { xs: "0.6rem", sm: "0.68rem" },
                                }}
                              />
                              <Chip
                                size="small"
                                label="Page 4"
                                variant="outlined"
                                sx={{ height: { xs: 18, sm: 20 }, fontSize: { xs: "0.6rem", sm: "0.68rem" } }}
                              />
                            </Stack>
                          </Box>
                        </Stack>

                        {/* 2x2 Options Grid for natural landscape laptop width */}
                        <Box
                          sx={{
                            display: "grid",
                            gridTemplateColumns: "1fr 1fr",
                            gap: { xs: 0.45, sm: 0.6 },
                            pl: { xs: 0, sm: 4.5 },
                          }}
                        >
                          {sampleOptions.map((opt) => (
                            <Box
                              key={opt.letter}
                              sx={{
                                px: { xs: 0.75, sm: 1.1 },
                                py: { xs: 0.35, sm: 0.5 },
                                borderRadius: "7px",
                                border: "1px solid",
                                borderColor: opt.isCorrect ? "success.main" : "divider",
                                bgcolor: opt.isCorrect ? "success.light" : "background.default",
                                display: "flex",
                                alignItems: "center",
                                gap: 0.5,
                                minWidth: 0,
                              }}
                            >
                              <Typography
                                variant="caption"
                                fontWeight={700}
                                sx={{
                                  color: opt.isCorrect ? "success.dark" : "text.secondary",
                                  fontSize: { xs: "0.62rem", sm: "0.72rem" },
                                }}
                              >
                                {opt.letter}.
                              </Typography>
                              <Typography
                                variant="caption"
                                noWrap
                                sx={{
                                  color: opt.isCorrect ? "success.dark" : "text.primary",
                                  fontWeight: opt.isCorrect ? 600 : 400,
                                  fontSize: { xs: "0.64rem", sm: "0.75rem" },
                                }}
                              >
                                {opt.text}
                              </Typography>
                            </Box>
                          ))}
                        </Box>

                        <Box
                          sx={{
                            display: { xs: "none", sm: "block" },
                            ml: 4.5,
                            px: 1.1,
                            py: 0.75,
                            borderRadius: "7px",
                            bgcolor: "rgba(46, 138, 153, 0.08)",
                            borderLeft: "3px solid",
                            borderColor: "secondary.main",
                          }}
                        >
                          <Typography variant="caption" sx={{ color: "text.secondary", lineHeight: 1.4, fontSize: "0.72rem" }}>
                            <Box component="span" sx={{ fontWeight: 700, color: "secondary.dark" }}>
                              Answer:{" "}
                            </Box>
                            A convex mirror forms an erect, smaller image and gives a wider view of the road behind.
                          </Typography>
                        </Box>

                        <Divider sx={{ display: { xs: "none", sm: "block" } }} />

                        <Stack
                          direction="row"
                          justifyContent="space-between"
                          alignItems="center"
                          sx={{ color: "text.secondary", display: { xs: "none", sm: "flex" } }}
                        >
                          <Typography variant="caption" sx={{ color: "text.secondary", fontSize: "0.7rem" }}>
                            Teacher controls: review, edit or reuse
                          </Typography>
                          <Stack direction="row" spacing={1.25} alignItems="center">
                            <Stack direction="row" spacing={0.4} alignItems="center">
                              <EditOutlined sx={{ fontSize: 13 }} />
                              <Typography variant="caption" fontWeight={600} sx={{ fontSize: "0.7rem" }}>
                                Edit
                              </Typography>
                            </Stack>
                            <Stack direction="row" spacing={0.4} alignItems="center">
                              <ContentCopyOutlined sx={{ fontSize: 13 }} />
                              <Typography variant="caption" fontWeight={600} sx={{ fontSize: "0.7rem" }}>
                                Copy
                              </Typography>
                            </Stack>
                          </Stack>
                        </Stack>
                      </Stack>
                    </Paper>
                  </Stack>
                </Box>
              </Box>

              {/* Laptop Base (wider than screen lid for realistic laptop silhouette) */}
              <Box
                aria-hidden
                sx={{
                  mx: { xs: -1, sm: -1.75 },
                  height: { xs: 9, sm: 12 },
                  borderRadius: "0 0 10px 10px",
                  background: "linear-gradient(180deg, #CBD5E1 0%, #94A3B8 100%)",
                  position: "relative",
                  boxShadow: "0 6px 16px rgba(15, 23, 42, 0.14)",
                  "&::before": {
                    content: '""',
                    position: "absolute",
                    top: 0,
                    left: "50%",
                    transform: "translateX(-50%)",
                    width: 68,
                    height: 4,
                    borderRadius: "0 0 5px 5px",
                    bgcolor: "#64748B",
                  },
                }}
              />
            </Box>

            {/* Companion Phone Mockup (Proportional 9:17 portrait phone at bottom-right) */}
            <Box
              sx={{
                display: "flex",
                flexDirection: "column",
                position: "absolute",
                right: 0,
                bottom: 0,
                width: { xs: 92, sm: 134 },
                height: { xs: 168, sm: 248 },
                bgcolor: "#102A48",
                borderRadius: { xs: "14px", sm: "20px" },
                p: { xs: 0.5, sm: 0.75 },
                pt: { xs: 1.05, sm: 1.45 },
                pb: { xs: 0.7, sm: 1 },
                boxShadow: "0 18px 36px rgba(16, 42, 72, 0.28)",
                border: "2px solid rgba(255, 255, 255, 0.2)",
                zIndex: 2,
              }}
            >
              {/* Phone Speaker Notch */}
              <Box
                aria-hidden
                sx={{
                  position: "absolute",
                  top: { xs: 4, sm: 6 },
                  left: "50%",
                  transform: "translateX(-50%)",
                  width: { xs: 24, sm: 30 },
                  height: 3.5,
                  borderRadius: "999px",
                  bgcolor: "rgba(184, 237, 245, 0.35)",
                }}
              />

              {/* Phone Screen */}
              <Box
                sx={{
                  flex: 1,
                  display: "flex",
                  flexDirection: "column",
                  bgcolor: "background.paper",
                  borderRadius: { xs: "10px", sm: "13px" },
                  overflow: "hidden",
                }}
              >
                <Box
                  sx={{
                    px: { xs: 0.75, sm: 1 },
                    py: { xs: 0.55, sm: 0.8 },
                    bgcolor: "primary.main",
                    color: "common.white",
                  }}
                >
                  <Stack direction="row" alignItems="center" justifyContent="space-between">
                    <Typography
                      variant="caption"
                      fontWeight={700}
                      sx={{ fontSize: { xs: "0.54rem", sm: "0.66rem" } }}
                      noWrap
                    >
                      AI Assistant
                    </Typography>
                    <AutoAwesomeOutlined sx={{ fontSize: { xs: 10, sm: 12 }, color: "#B8EDF5", flexShrink: 0 }} />
                  </Stack>
                  <Typography
                    variant="caption"
                    sx={{ fontSize: { xs: "0.48rem", sm: "0.58rem" }, color: "#B8EDF5", display: "block" }}
                    noWrap
                  >
                    Physics · Class 10
                  </Typography>
                </Box>

                <Stack spacing={{ xs: 0.45, sm: 0.65 }} sx={{ p: { xs: 0.55, sm: 0.8 }, flex: 1 }}>
                  <Box
                    sx={{
                      p: { xs: 0.5, sm: 0.65 },
                      borderRadius: "7px",
                      bgcolor: "success.light",
                      border: "1px solid",
                      borderColor: "success.main",
                    }}
                  >
                    <Typography
                      variant="caption"
                      fontWeight={700}
                      sx={{ fontSize: { xs: "0.52rem", sm: "0.62rem" }, color: "success.dark", display: "block" }}
                      noWrap
                    >
                      10 Ready
                    </Typography>
                    <Typography
                      variant="caption"
                      sx={{ fontSize: { xs: "0.46rem", sm: "0.55rem" }, color: "success.dark", display: "block" }}
                      noWrap
                    >
                      6 MCQ · 4 Short
                    </Typography>
                  </Box>

                  <Box
                    sx={{
                      p: { xs: 0.5, sm: 0.65 },
                      borderRadius: "7px",
                      bgcolor: "background.default",
                      border: "1px solid",
                      borderColor: "divider",
                    }}
                  >
                    <Typography
                      variant="caption"
                      fontWeight={600}
                      sx={{
                        fontSize: { xs: "0.5rem", sm: "0.58rem" },
                        color: "text.primary",
                        display: "block",
                        lineHeight: 1.3,
                      }}
                    >
                      Q1. Rear-view mirror?
                    </Typography>
                    <Typography
                      variant="caption"
                      fontWeight={700}
                      sx={{ fontSize: { xs: "0.48rem", sm: "0.56rem" }, color: "secondary.dark", display: "block", mt: 0.25 }}
                      noWrap
                    >
                      Ans: Convex
                    </Typography>
                  </Box>

                  <Stack direction="row" spacing={0.45} sx={{ mt: "auto", display: { xs: "none", sm: "flex" } }}>
                    <Box
                      sx={{
                        flex: 1,
                        py: 0.4,
                        borderRadius: "6px",
                        bgcolor: "primary.main",
                        color: "common.white",
                        textAlign: "center",
                      }}
                    >
                      <Typography variant="caption" fontWeight={700} sx={{ fontSize: "0.56rem" }}>
                        Verify
                      </Typography>
                    </Box>
                    <Box
                      sx={{
                        flex: 1,
                        py: 0.4,
                        borderRadius: "6px",
                        border: "1px solid",
                        borderColor: "divider",
                        color: "text.primary",
                        textAlign: "center",
                      }}
                    >
                      <Typography variant="caption" fontWeight={600} sx={{ fontSize: "0.56rem" }}>
                        Edit
                      </Typography>
                    </Box>
                  </Stack>
                </Stack>
              </Box>
            </Box>
          </Box>
        </Box>
      </Container>
    </Box>
  );
}
