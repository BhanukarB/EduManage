import Image from "next/image";
import type { ReactElement } from "react";
import { Box, Typography, type SxProps, type Theme } from "@mui/material";
import edbookLogo from "../../../public/edbook-logo.png";

export type BrandLogoSize = "sm" | "md" | "lg" | "xl";

interface BrandLogoProps {
  size?: BrandLogoSize;
  inverted?: boolean;
  label?: string;
  sx?: SxProps<Theme>;
}

interface BrandLockupProps {
  size?: BrandLogoSize;
  inverted?: boolean;
  label?: string;
  subtitle?: string;
  sx?: SxProps<Theme>;
}

const iconSizes: Record<BrandLogoSize, number> = {
  sm: 36,
  md: 44,
  lg: 72,
  xl: 84,
};

const wordmarkSizes: Record<BrandLogoSize, string> = {
  sm: "1.75rem",
  md: "2rem",
  lg: "2.5rem",
  xl: "2.875rem",
};

const logoRadii: Record<BrandLogoSize, string> = {
  sm: "4px",
  md: "6px",
  lg: "12px",
  xl: "14px",
};

/**
 * Renders the EdBook logo image.
 */
export function BrandLogo({ size = "md", inverted = false, label = "EdBook", sx }: BrandLogoProps): ReactElement {
  const iconSize = iconSizes[size];

  return (
    <Box
      sx={[
        {
          width: iconSize,
          height: iconSize,
          borderRadius: logoRadii[size],
          overflow: "hidden",
          bgcolor: "common.white",
          border: inverted ? "none" : "1px solid",
          borderColor: "divider",
          boxShadow: inverted ? "0 8px 24px rgba(15, 23, 42, 0.22)" : "none",
          display: "grid",
          placeItems: "center",
          flexShrink: 0,
        },
        ...(Array.isArray(sx) ? sx : sx ? [sx] : []),
      ]}
    >
      <Image src={edbookLogo} alt={`${label} logo`} width={iconSize} height={iconSize} style={{ objectFit: "cover" }} loading="eager" />
    </Box>
  );
}

/**
 * Renders the EdBook logo paired with the two-tone "edbook" wordmark.
 */
export function BrandLockup({ size = "md", inverted = false, label = "EdBook", subtitle, sx }: BrandLockupProps): ReactElement {
  return (
    <Box
      sx={[
        {
          display: "inline-flex",
          alignItems: "center",
          gap: size === "xl" || size === "lg" ? 2 : 1.5,
        },
        ...(Array.isArray(sx) ? sx : sx ? [sx] : []),
      ]}
    >
      <BrandLogo size={size} inverted={inverted} label={label} />
      <Box sx={{ display: "flex", flexDirection: "column" }}>
        <Typography
          component="span"
          sx={{
            fontSize: wordmarkSizes[size],
            fontWeight: 800,
            letterSpacing: "-0.03em",
            lineHeight: 1,
            userSelect: "none",
          }}
        >
          <Box component="span" sx={{ color: inverted ? "common.white" : "primary.main" }}>
            ed
          </Box>
          <Box component="span" sx={{ color: inverted ? "secondary.light" : "secondary.main" }}>
            book
          </Box>
        </Typography>
        {subtitle && (
          <Typography
            variant="caption"
            sx={{
              mt: 0.75,
              color: inverted ? "rgba(255, 255, 255, 0.78)" : "text.secondary",
              fontWeight: 600,
              letterSpacing: "0.06em",
              textTransform: "uppercase",
              fontSize: "0.7rem",
            }}
          >
            {subtitle}
          </Typography>
        )}
      </Box>
    </Box>
  );
}
