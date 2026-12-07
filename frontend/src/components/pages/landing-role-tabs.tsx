"use client";

import { useEffect, useState, type MouseEvent, type ReactElement, type SyntheticEvent } from "react";
import { Box, ButtonBase, Chip, IconButton, Paper, Popover, Stack, SvgIcon, Tab, Tabs, Typography, type SvgIconProps } from "@mui/material";
import ApartmentOutlined from "@mui/icons-material/ApartmentOutlined";
import BusinessOutlined from "@mui/icons-material/BusinessOutlined";
import CheckCircleOutlineOutlined from "@mui/icons-material/CheckCircleOutlineOutlined";
import CloseOutlined from "@mui/icons-material/CloseOutlined";
import FamilyRestroomOutlined from "@mui/icons-material/FamilyRestroomOutlined";
import SchoolOutlined from "@mui/icons-material/SchoolOutlined";
import { BrandLogo } from "@/components/layout/brand-logo";

export type LandingRoleKey = "institute" | "teacher" | "student" | "guardian";

function TeacherIcon(props: SvgIconProps): ReactElement {
  return (
    <SvgIcon {...props} viewBox="0 0 24 24">
      <g
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {/* Whiteboard */}
        <path d="M9.5 3.5h10a1 1 0 0 1 1 1v7.5a1 1 0 0 1-1 1H13" />
        {/* Teacher */}
        <circle cx="7" cy="6.2" r="2.2" />
        <path d="M3 16.5v-2.2c0-2 1.6-3.5 3.6-3.5h2.6l3.9-2.2a.9.9 0 0 1 .9 1.55l-4 2.45a1 1 0 0 1-.5.15H8.2v1.6" />
        <path d="M5.6 14.5v2" />
        {/* Students */}
        <circle cx="9.4" cy="15.8" r="1.6" />
        <path d="M6.6 20.8c0-1.5 1.25-2.55 2.8-2.55s2.8 1.05 2.8 2.55" />
        <circle cx="16" cy="15.8" r="1.6" />
        <path d="M13.2 20.8c0-1.5 1.25-2.55 2.8-2.55s2.8 1.05 2.8 2.55" />
      </g>
    </SvgIcon>
  );
}

interface RoleDetail {
  key: LandingRoleKey;
  label: string;
  nodeLabel: string;
  headline: string;
  summary: string;
  badge: string;
  icon: ReactElement;
  nodeIcon: ReactElement;
  highlights: string[];
}

const roleDetails: RoleDetail[] = [
  {
    key: "institute",
    label: "Administrators",
    nodeLabel: "Administrators",
    badge: "Institute & Branch Control",
    headline: "Manage every branch, session and class from one place.",
    summary:
      "Run your school, coaching institute or tuition centre smoothly with clear control over branches, subjects, staff and permissions.",
    icon: <ApartmentOutlined fontSize="small" />,
    nodeIcon: <BusinessOutlined />,
    highlights: [
      "Manage branches, classes, teachers and students.",
      "Manage academic sessions and subjects.",
      "Manage daily institute activities.",
      "Control user access and permissions.",
    ],
  },
  {
    key: "teacher",
    label: "Teachers",
    nodeLabel: "Teachers",
    badge: "Daily Teaching & AI Assistant",
    headline: "Spend less time on paperwork and more time teaching.",
    summary:
      "Take attendance, update syllabus, share notes and use AI to prepare questions and answers from your study materials.",
    icon: <TeacherIcon fontSize="small" />,
    nodeIcon: <TeacherIcon />,
    highlights: [
      "Manage classes, syllabus and attendance.",
      "Share notes, question sets and study materials.",
      "Generate questions and answers with AI.",
      "Review, edit and reuse questions in your Question Bank.",
    ],
  },
  {
    key: "student",
    label: "Students",
    nodeLabel: "Students",
    badge: "Student Learning Hub",
    headline: "Everything you need for class, right on your phone or computer.",
    summary:
      "Find your class notes, study materials, question sets, syllabus topics and attendance in one simple place.",
    icon: <SchoolOutlined fontSize="small" />,
    nodeIcon: <SchoolOutlined />,
    highlights: [
      "Access study materials and notes anytime.",
      "View syllabus and daily class activities.",
      "Access question papers and practice sets.",
      "Check attendance records from phone or computer.",
    ],
  },
  {
    key: "guardian",
    label: "Parents / Guardians",
    nodeLabel: "Parents",
    badge: "Parent & Guardian Updates",
    headline: "Stay informed about your child's learning and attendance.",
    summary:
      "Give parents and guardians clear, timely updates on attendance, syllabus progress and class activities.",
    icon: <FamilyRestroomOutlined fontSize="small" />,
    nodeIcon: <FamilyRestroomOutlined />,
    highlights: [
      "Check their child's daily attendance.",
      "Stay informed about study materials and question sets.",
      "Follow their child's academic progress across subjects.",
    ],
  },
];

const nodePositions: Record<LandingRoleKey, { gridColumn: number; gridRow: number }> = {
  institute: { gridColumn: 2, gridRow: 1 },
  teacher: { gridColumn: 1, gridRow: 2 },
  student: { gridColumn: 3, gridRow: 2 },
  guardian: { gridColumn: 2, gridRow: 3 },
};

/**
 * Interactive hub-and-spoke diagram and role switcher showcasing how EdBook supports each persona.
 */
export function LandingRoleTabs(): ReactElement {
  const [activeKey, setActiveKey] = useState<LandingRoleKey>("institute");
  const [tileAnchor, setTileAnchor] = useState<HTMLElement | null>(null);
  const [tileRoleKey, setTileRoleKey] = useState<LandingRoleKey | null>(null);
  const [isFading, setIsFading] = useState(false);

  const activeRole = roleDetails.find((item) => item.key === activeKey) ?? roleDetails[0];
  const tileRole = tileRoleKey ? roleDetails.find((item) => item.key === tileRoleKey) ?? null : null;

  useEffect(() => {
    if (!tileAnchor || !tileRoleKey) return;

    const fadeTimer = window.setTimeout(() => {
      setIsFading(true);
    }, 5000);

    const closeTimer = window.setTimeout(() => {
      setTileAnchor(null);
      setTileRoleKey(null);
      setIsFading(false);
    }, 7000);

    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(closeTimer);
    };
  }, [tileAnchor, tileRoleKey]);

  function handleChange(_event: SyntheticEvent, newValue: LandingRoleKey): void {
    setActiveKey(newValue);
  }

  function handleNodeClick(event: MouseEvent<HTMLButtonElement>, roleKey: LandingRoleKey): void {
    setActiveKey(roleKey);
    if (tileRoleKey === roleKey && tileAnchor) {
      setTileAnchor(null);
      setTileRoleKey(null);
      setIsFading(false);
      return;
    }
    setIsFading(false);
    setTileAnchor(event.currentTarget);
    setTileRoleKey(roleKey);
  }

  function handleCloseTile(): void {
    setTileAnchor(null);
    setTileRoleKey(null);
    setIsFading(false);
  }

  return (
    <Box>
      {/* Interactive Hub-and-Spoke Connection Diagram */}
      <Box
        sx={{
          position: "relative",
          maxWidth: 520,
          mx: "auto",
          mb: 3,
          py: 1,
          display: "grid",
          gridTemplateColumns: "1fr auto 1fr",
          gridTemplateRows: "auto auto auto",
          alignItems: "center",
          justifyItems: "center",
          gap: { xs: 1.75, sm: 2.5 },
        }}
      >
        <Box
          aria-hidden
          sx={{
            position: "absolute",
            top: 118,
            bottom: "50%",
            left: "50%",
            transform: "translateX(-50%)",
            borderLeft: "2px dashed rgba(46, 138, 153, 0.35)",
            zIndex: 0,
          }}
        />
        <Box
          aria-hidden
          sx={{
            position: "absolute",
            top: "50%",
            bottom: 78,
            left: "50%",
            transform: "translateX(-50%)",
            borderLeft: "2px dashed rgba(46, 138, 153, 0.35)",
            zIndex: 0,
          }}
        />
        <Box
          aria-hidden
          sx={{
            position: "absolute",
            left: 64,
            right: 64,
            top: "50%",
            transform: "translateY(-50%)",
            borderTop: "2px dashed rgba(46, 138, 153, 0.35)",
            zIndex: 0,
          }}
        />

        {/* Center: EdBook logo hub */}
        <Box
          sx={{
            gridColumn: 2,
            gridRow: 2,
            zIndex: 2,
            width: { xs: 108, sm: 124 },
            height: { xs: 108, sm: 124 },
            borderRadius: "50%",
            bgcolor: "primary.dark",
            display: "grid",
            placeItems: "center",
            boxShadow: "0 14px 32px rgba(16, 42, 72, 0.24)",
            border: "4px solid #FFFFFF",
          }}
        >
          <BrandLogo size="lg" inverted />
        </Box>

        {roleDetails.map((role) => {
          const isSelected = role.key === activeKey;
          const pos = nodePositions[role.key];
          return (
            <ButtonBase
              key={role.key}
              onClick={(event) => handleNodeClick(event, role.key)}
              aria-pressed={isSelected}
              aria-label={`Select ${role.nodeLabel}`}
              sx={{
                gridColumn: pos.gridColumn,
                gridRow: pos.gridRow,
                zIndex: 1,
                borderRadius: "16px",
                p: 0.75,
                flexDirection: "column",
                gap: 1,
                transition: "transform 0.15s ease",
                "&:hover": { transform: "translateY(-2px)" },
              }}
            >
              <Box
                sx={{
                  width: 68,
                  height: 68,
                  borderRadius: "50%",
                  bgcolor: isSelected ? "primary.main" : "background.paper",
                  border: "2px solid",
                  borderColor: isSelected ? "primary.main" : "rgba(46, 138, 153, 0.25)",
                  color: isSelected ? "common.white" : "primary.main",
                  display: "grid",
                  placeItems: "center",
                  boxShadow: isSelected
                    ? "0 10px 24px rgba(27, 67, 112, 0.24)"
                    : "0 6px 18px rgba(16, 42, 72, 0.06)",
                  transition: "all 0.2s ease",
                }}
              >
                {role.nodeIcon}
              </Box>
              <Typography
                variant="subtitle2"
                fontWeight={700}
                sx={{
                  color: isSelected ? "primary.main" : "text.primary",
                }}
              >
                {role.nodeLabel}
              </Typography>
            </ButtonBase>
          );
        })}

        <Popover
          open={Boolean(tileAnchor && tileRole)}
          anchorEl={tileAnchor}
          onClose={handleCloseTile}
          anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
          transformOrigin={{ vertical: "top", horizontal: "center" }}
          slotProps={{
            paper: {
              sx: {
                mt: 1,
                p: 2,
                maxWidth: 280,
                borderRadius: "14px",
                bgcolor: "secondary.main",
                color: "secondary.contrastText",
                border: "1px solid rgba(255, 255, 255, 0.2)",
                boxShadow: "0 14px 32px rgba(16, 42, 72, 0.2)",
                opacity: isFading ? 0 : 1,
                transition: "opacity 2s ease",
              },
            },
          }}
        >
          {tileRole && (
            <Box>
              <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1} sx={{ mb: 0.75 }}>
                <Typography variant="subtitle2" fontWeight={700} sx={{ color: "common.white" }}>
                  {tileRole.nodeLabel}
                </Typography>
                <IconButton
                  size="small"
                  aria-label="Close role tile"
                  onClick={handleCloseTile}
                  sx={{ color: "rgba(255, 255, 255, 0.85)", "&:hover": { bgcolor: "rgba(255, 255, 255, 0.14)" } }}
                >
                  <CloseOutlined fontSize="small" />
                </IconButton>
              </Stack>
              <Typography variant="body2" sx={{ color: "rgba(255, 255, 255, 0.92)", lineHeight: 1.55 }}>
                {tileRole.summary}
              </Typography>
            </Box>
          )}
        </Popover>
      </Box>

      <Box sx={{ display: "flex", justifyContent: "center", mb: 3 }}>
        <Tabs
          value={activeKey}
          onChange={handleChange}
          variant="scrollable"
          scrollButtons="auto"
          aria-label="EdBook user roles"
          sx={{
            bgcolor: "background.paper",
            border: "1px solid",
            borderColor: "divider",
            borderRadius: "12px",
            p: 0.75,
            minHeight: 48,
            "& .MuiTabs-indicator": {
              display: "none",
            },
            "& .MuiTab-root": {
              borderRadius: "8px",
              px: 2.25,
              minHeight: 40,
              color: "text.secondary",
              "&.Mui-selected": {
                bgcolor: "primary.main",
                color: "common.white",
              },
            },
          }}
        >
          {roleDetails.map((role) => (
            <Tab
              key={role.key}
              value={role.key}
              label={role.label}
              icon={role.icon}
              iconPosition="start"
            />
          ))}
        </Tabs>
      </Box>

      <Paper
        variant="outlined"
        sx={{
          p: { xs: 3, md: 5 },
          borderRadius: "20px",
          bgcolor: "background.paper",
          boxShadow: "0 10px 30px rgba(15, 23, 42, 0.04)",
        }}
      >
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: { xs: "1fr", md: "1.05fr 0.95fr" },
            gap: { xs: 3.5, md: 5 },
            alignItems: "center",
          }}
        >
          <Box>
            <Chip
              label={activeRole.badge}
              size="small"
              sx={{
                bgcolor: "info.light",
                color: "info.dark",
                mb: 2,
              }}
            />
            <Typography variant="h4" component="h3" sx={{ color: "text.primary", mb: 1.5 }}>
              {activeRole.headline}
            </Typography>
            <Typography variant="body1" sx={{ color: "text.secondary", maxWidth: 520 }}>
              {activeRole.summary}
            </Typography>
          </Box>

          <Stack spacing={1.75}>
            {activeRole.highlights.map((point) => (
              <Box
                key={point}
                sx={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: 1.5,
                  p: 2,
                  borderRadius: "12px",
                  bgcolor: "background.default",
                  border: "1px solid",
                  borderColor: "divider",
                }}
              >
                <CheckCircleOutlineOutlined
                  fontSize="small"
                  sx={{ color: "secondary.main", mt: 0.25, flexShrink: 0 }}
                />
                <Typography variant="body2" sx={{ color: "text.primary", fontWeight: 500 }}>
                  {point}
                </Typography>
              </Box>
            ))}
          </Stack>
        </Box>
      </Paper>
    </Box>
  );
}
