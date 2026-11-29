import Image from "next/image";
import type { ReactElement } from "react";
import { Box, type SxProps, type Theme } from "@mui/material";
import edbookLogo from "../../../public/edbook-logo.png";

interface BrandLogoProps {
  size?: "sm" | "md" | "lg";
  inverted?: boolean;
  label?: string;
  sx?: SxProps<Theme>;
}

const iconSizes: Record<NonNullable<BrandLogoProps["size"]>, number> = {
  sm: 36,
  md: 44,
  lg: 72,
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
          borderRadius: size === "lg" ? "8px" : size === "md" ? "6px" : "4px",
          overflow: "hidden",
          bgcolor: "common.white",
          border: inverted ? "none" : "1px solid",
          borderColor: "divider",
          display: "grid",
          placeItems: "center",
          flexShrink: 0,
        },
        ...(Array.isArray(sx) ? sx : sx ? [sx] : []),
      ]}
    >
      <Image src={edbookLogo} alt={`${label} logo`} width={iconSize} height={iconSize} style={{ objectFit: "cover" }} priority />
    </Box>
  );
}
