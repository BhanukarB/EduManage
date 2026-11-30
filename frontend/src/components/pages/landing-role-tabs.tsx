"use client";

import { useCallback, useEffect, useRef, useState, type ReactElement, type SyntheticEvent } from "react";
import { Box, ButtonBase, Chip, ClickAwayListener, IconButton, Paper, Stack, SvgIcon, Tab, Tabs, Typography, type SvgIconProps } from "@mui/material";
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
    label: "Institutes & Admins",
    nodeLabel: "Administrators",
    badge: "Organisation & Branch Control",
    headline: "Run every branch, session, and class from one place.",
    summary:
      "Structure your school or coaching academy with multi-branch oversight, academic sessions, subjects, and role-based permissions.",
    icon: <ApartmentOutlined fontSize="small" />,
    nodeIcon: <BusinessOutlined />,
    highlights: [
      "Manage multiple branches and academic sessions under one organisation",
      "Organise classes, batches, subjects, and staff assignments",
      "Control access with dedicated roles for managers, teachers, students, and guardians",
    ],
  },
  {
    key: "teacher",
    label: "Teachers",
    nodeLabel: "Teachers",
    badge: "Daily Teaching Workflow",
    headline: "Less admin work, more time for teaching.",
    summary:
      "Keep every class on track with structured syllabus management, fast daily attendance, and streamlined assignment distribution.",
    icon: <TeacherIcon fontSize="small" />,
    nodeIcon: <TeacherIcon />,
    highlights: [
      "Plan and update subject syllabi unit by unit across classes",
      "Mark daily student attendance in seconds with clear records",
      "Create assignments and share teaching materials directly with students",
    ],
  },
  {
    key: "student",
    label: "Students",
    nodeLabel: "Students",
    badge: "Focused Learning Hub",
    headline: "Everything needed for a class, always easy to find.",
    summary:
      "Stay on top of coursework with a clear view of enrolled classes, upcoming syllabus topics, study resources, and assignments.",
    icon: <SchoolOutlined fontSize="small" />,
    nodeIcon: <SchoolOutlined />,
    highlights: [
      "View your class schedule, subjects, and current syllabus progress",
      "Access teacher-shared notes, guides, and teaching materials anytime",
      "Track assignment instructions and deadlines in one organised list",
    ],
  },
  {
    key: "guardian",
    label: "Guardians",
    nodeLabel: "Guardians",
    badge: "Parent & Ward Visibility",
    headline: "Stay informed on your ward's progress without chasing updates.",
    summary:
      "Give parents and guardians transparent, read-only visibility into attendance, assignments, and academic milestones.",
    icon: <FamilyRestroomOutlined fontSize="small" />,
    nodeIcon: <FamilyRestroomOutlined />,
    highlights: [
      "Monitor daily attendance trends and class participation",
      "Check assignment completion and upcoming academic deadlines",
      "Follow syllabus coverage and overall ward progress across subjects",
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
  const [tileRoleKey, setTileRoleKey] = useState<LandingRoleKey | null>(null);
  const [isFading, setIsFading] = useState(false);
  const [bridgePath, setBridgePath] = useState<string | null>(null);

  const diagramRef = useRef<HTMLDivElement | null>(null);
  const popupRef = useRef<HTMLDivElement | null>(null);
  const nodeCircleRefs = useRef<Partial<Record<LandingRoleKey, HTMLDivElement | null>>>({});

  const activeRole = roleDetails.find((item) => item.key === activeKey) ?? roleDetails[0];
  const tileRole = tileRoleKey ? roleDetails.find((item) => item.key === tileRoleKey) ?? null : null;

  const updateBridgePath = useCallback(() => {
    const diagramEl = diagramRef.current;
    const popupEl = popupRef.current;
    const circleEl = tileRoleKey ? nodeCircleRefs.current[tileRoleKey] : null;
    if (!diagramEl || !popupEl || !circleEl) {
      setBridgePath(null);
      return;
    }

    const dRect = diagramEl.getBoundingClientRect();
    const pRect = popupEl.getBoundingClientRect();
    const cRect = circleEl.getBoundingClientRect();

    const x0 = pRect.left - dRect.left + pRect.width / 2;
    const y0 = pRect.top - dRect.top + pRect.height / 2;
    const R = pRect.width / 2;

    const x1 = cRect.left - dRect.left + cRect.width / 2;
    const y1 = cRect.top - dRect.top + cRect.height / 2;
    const r = cRect.width / 2;

    const dx = x1 - x0;
    const dy = y1 - y0;
    const dist = Math.hypot(dx, dy);
    if (dist < 1) {
      setBridgePath(null);
      return;
    }

    const ux = dx / dist;
    const uy = dy / dist;
    const px = -uy;
    const py = ux;

    const alpha = (38 * Math.PI) / 180;
    const beta = (55 * Math.PI) / 180;
    const cosA = Math.cos(alpha);
    const sinA = Math.sin(alpha);
    const cosB = Math.cos(beta);
    const sinB = Math.sin(beta);

    const a1x = x0 + R * (cosA * ux + sinA * px);
    const a1y = y0 + R * (cosA * uy + sinA * py);
    const a2x = x0 + R * (cosA * ux - sinA * px);
    const a2y = y0 + R * (cosA * uy - sinA * py);

    const b1x = x1 + r * (-cosB * ux + sinB * px);
    const b1y = y1 + r * (-cosB * uy + sinB * py);
    const b2x = x1 + r * (-cosB * ux - sinB * px);
    const b2y = y1 + r * (-cosB * uy - sinB * py);

    const span = Math.max(8, dist - R * cosA - r * cosB);
    const handle = span * 0.42;

    const tA1x = sinA * ux - cosA * px;
    const tA1y = sinA * uy - cosA * py;
    const tB1x = -sinB * ux - cosB * px;
    const tB1y = -sinB * uy - cosB * py;

    const tA2x = sinA * ux + cosA * px;
    const tA2y = sinA * uy + cosA * py;
    const tB2x = -sinB * ux + cosB * px;
    const tB2y = -sinB * uy + cosB * py;

    const d = [
      `M ${a1x.toFixed(2)} ${a1y.toFixed(2)}`,
      `C ${(a1x + handle * tA1x).toFixed(2)} ${(a1y + handle * tA1y).toFixed(2)}, ${(b1x + handle * tB1x).toFixed(2)} ${(b1y + handle * tB1y).toFixed(2)}, ${b1x.toFixed(2)} ${b1y.toFixed(2)}`,
      `L ${b2x.toFixed(2)} ${b2y.toFixed(2)}`,
      `C ${(b2x + handle * tB2x).toFixed(2)} ${(b2y + handle * tB2y).toFixed(2)}, ${(a2x + handle * tA2x).toFixed(2)} ${(a2y + handle * tA2y).toFixed(2)}, ${a2x.toFixed(2)} ${a2y.toFixed(2)}`,
      "Z",
    ].join(" ");

    setBridgePath(d);
  }, [tileRoleKey]);

  useEffect(() => {
    updateBridgePath();
    const diagramEl = diagramRef.current;
    if (!diagramEl || !tileRoleKey) return;

    const observer = new ResizeObserver(() => {
      updateBridgePath();
    });
    observer.observe(diagramEl);
    return () => observer.disconnect();
  }, [tileRoleKey, updateBridgePath]);

  useEffect(() => {
    if (!tileRoleKey) return;

    const fadeTimer = window.setTimeout(() => {
      setIsFading(true);
    }, 5000);

    const closeTimer = window.setTimeout(() => {
      setTileRoleKey(null);
      setIsFading(false);
    }, 7000);

    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(closeTimer);
    };
  }, [tileRoleKey]);

  function handleChange(_event: SyntheticEvent, newValue: LandingRoleKey): void {
    setActiveKey(newValue);
  }

  function handleNodeClick(roleKey: LandingRoleKey): void {
    setActiveKey(roleKey);
    if (tileRoleKey === roleKey) {
      setTileRoleKey(null);
      setIsFading(false);
      return;
    }
    setIsFading(false);
    setTileRoleKey(roleKey);
  }

  function handleCloseTile(): void {
    setTileRoleKey(null);
    setIsFading(false);
  }

  return (
    <Box>
      {/* Interactive Hub-and-Spoke Connection Diagram */}
      <ClickAwayListener onClickAway={handleCloseTile}>
        <Box
          ref={diagramRef}
          sx={{
            position: "relative",
            maxWidth: 580,
            mx: "auto",
            mb: 3,
            py: 1,
            display: "grid",
            gridTemplateColumns: "1fr auto 1fr",
            gridTemplateRows: "auto auto auto",
            alignItems: "center",
            justifyItems: "center",
            rowGap: { xs: 5.5, sm: 7.5 },
            columnGap: { xs: 2, sm: 3.5 },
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
          const isPopupTarget = role.key === tileRoleKey;
          const pos = nodePositions[role.key];
          return (
            <ButtonBase
              key={role.key}
              onClick={() => handleNodeClick(role.key)}
              aria-pressed={isSelected}
              aria-label={`Select ${role.nodeLabel}`}
              sx={{
                gridColumn: pos.gridColumn,
                gridRow: pos.gridRow,
                zIndex: isPopupTarget ? 4 : 1,
                borderRadius: "16px",
                p: 0.75,
                flexDirection: "column",
                gap: 1,
                transition: "transform 0.15s ease",
                "&:hover": { transform: "translateY(-2px)" },
              }}
            >
              <Box
                ref={(el: HTMLDivElement | null) => {
                  nodeCircleRefs.current[role.key] = el;
                }}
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
                  boxShadow: isPopupTarget
                    ? "none"
                    : isSelected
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
                  opacity: isPopupTarget && role.key === "institute" ? 0 : 1,
                  transition: "opacity 0.15s ease",
                }}
              >
                {role.nodeLabel}
              </Typography>
            </ButtonBase>
          );
        })}

        {tileRole && bridgePath && (
          <Box
            component="svg"
            aria-hidden
            sx={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              pointerEvents: "none",
              zIndex: 2,
              color: "primary.main",
              opacity: isFading ? 0 : 1,
              transition: "opacity 2s ease",
            }}
          >
            <path d={bridgePath} fill="currentColor" />
          </Box>
        )}

        {tileRole && (
          <Box
            ref={popupRef}
            role="dialog"
            aria-label={`${tileRole.nodeLabel} details`}
            sx={{
              position: "absolute",
              top: "50%",
              left: "50%",
              transform: "translate(-50%, -50%)",
              zIndex: 3,
              width: { xs: 188, sm: 208 },
              height: { xs: 188, sm: 208 },
              borderRadius: "50%",
              bgcolor: "primary.main",
              color: "common.white",
              p: { xs: 2.25, sm: 2.75 },
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              textAlign: "center",
              boxShadow: "0 18px 42px rgba(16, 42, 72, 0.28)",
              opacity: isFading ? 0 : 1,
              transition: "opacity 2s ease",
            }}
          >
            <IconButton
              size="small"
              aria-label="Close role tile"
              onClick={handleCloseTile}
              sx={{
                position: "absolute",
                top: { xs: 14, sm: 18 },
                right: { xs: 36, sm: 42 },
                color: "rgba(255, 255, 255, 0.85)",
                "&:hover": { bgcolor: "rgba(255, 255, 255, 0.14)" },
              }}
            >
              <CloseOutlined fontSize="small" />
            </IconButton>
            <Typography variant="subtitle2" fontWeight={700} sx={{ color: "common.white", mb: 0.5 }}>
              {tileRole.nodeLabel}
            </Typography>
            <Typography
              variant="body2"
              sx={{
                color: "rgba(255, 255, 255, 0.92)",
                fontSize: { xs: "0.72rem", sm: "0.78rem" },
                lineHeight: 1.4,
              }}
            >
              {tileRole.summary}
            </Typography>
          </Box>
        )}
        </Box>
      </ClickAwayListener>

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
