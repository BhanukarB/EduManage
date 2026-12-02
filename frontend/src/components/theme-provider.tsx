"use client";

import { createTheme, ThemeProvider as MuiThemeProvider } from "@mui/material/styles";
import type { ReactNode } from "react";

const theme = createTheme({
  palette: {
    mode: "light",
    primary: { main: "#1B4370", light: "#3A6EA5", dark: "#102A48", contrastText: "#fff" },
    secondary: { main: "#2E8A99", light: "#56B0BE", dark: "#1E626E", contrastText: "#fff" },
    success: { main: "#5E8B32", light: "#E8F3DC", dark: "#446822" },
    warning: { main: "#F59E0B", light: "#FEF3C7", dark: "#B45309" },
    error: { main: "#DC2626", light: "#FEE2E2", dark: "#B91C1C" },
    info: { main: "#2E8A99", light: "#E0F2F5", dark: "#1E626E" },
    background: { default: "#F8FAFC", paper: "#FFFFFF" },
    divider: "rgba(15, 23, 42, 0.08)",
    text: { primary: "#1E293B", secondary: "#64748B" },
  },
  shape: { borderRadius: 8 },
  typography: {
    fontFamily: 'var(--font-inter), ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    h4: { fontSize: "1.75rem", fontWeight: 700, lineHeight: 1.3, letterSpacing: "-0.01em" },
    h5: { fontSize: "1.35rem", fontWeight: 700, lineHeight: 1.4 },
    h6: { fontSize: "1.1rem", fontWeight: 600, lineHeight: 1.5 },
    subtitle1: { fontSize: "1rem", fontWeight: 600 },
    subtitle2: { fontSize: "0.875rem", fontWeight: 600 },
    body1: { fontSize: "0.9375rem", lineHeight: 1.6 },
    body2: { fontSize: "0.8125rem", lineHeight: 1.5 },
    caption: { fontSize: "0.75rem", fontWeight: 500, letterSpacing: "0.04em" },
    overline: { fontSize: "0.6875rem", fontWeight: 700, letterSpacing: "0.08em" },
    button: { textTransform: "none", fontWeight: 600 },
  },
  components: {
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: { borderRadius: 8, padding: "8px 20px", fontSize: "0.875rem" },
        outlined: { borderColor: "rgba(15, 23, 42, 0.14)" },
      },
    },
    MuiPaper: {
      defaultProps: { elevation: 0 },
      styleOverrides: {
        root: { backgroundImage: "none" },
        outlined: { borderColor: "rgba(15, 23, 42, 0.08)" },
      },
    },
    MuiTextField: {
      defaultProps: { variant: "outlined", size: "medium" },
      styleOverrides: { root: { "& .MuiOutlinedInput-root": { borderRadius: 8 } } },
    },
    MuiDialog: { styleOverrides: { paper: ({ theme }) => ({ "&:not(.MuiDialog-paperFullScreen)": { borderRadius: 16, [theme.breakpoints.down("sm")]: { margin: 12, maxHeight: "calc(100dvh - 24px)", "&.MuiDialog-paperFullWidth": { width: "calc(100% - 24px)" } } } }) } },
    MuiDialogTitle: { styleOverrides: { root: { paddingBottom: 8 } } },
    MuiDialogContent: { styleOverrides: { dividers: { paddingTop: 24, paddingBottom: 24 } } },
    MuiDialogActions: { styleOverrides: { root: { padding: "16px 24px", gap: 8, flexWrap: "wrap" } } },
    MuiTablePagination: {
      styleOverrides: { toolbar: ({ theme }) => ({
        [theme.breakpoints.down("sm")]: {
          flexWrap: "wrap", justifyContent: "flex-end", paddingInline: 8,
          "& .MuiTablePagination-spacer": { display: "none" },
          "& .MuiTablePagination-actions, & .MuiTablePagination-input": { marginInline: 4 },
        },
      }) },
    },
    MuiTab: {
      styleOverrides: { root: { textTransform: "none", fontWeight: 600, fontSize: "0.875rem", minHeight: 44 } },
    },
    MuiListItemButton: {
      styleOverrides: { root: { borderRadius: 8, "&.Mui-selected": { backgroundColor: "rgba(27, 67, 112, 0.08)" } } },
    },
    MuiAlert: { styleOverrides: { root: { borderRadius: 8 } } },
    MuiDivider: { styleOverrides: { root: { borderColor: "rgba(15, 23, 42, 0.06)" } } },
    MuiChip: { styleOverrides: { root: { fontWeight: 600, fontSize: "0.75rem" } } },
  },
});

export function ThemeProvider({ children }: { children: ReactNode }) {
  return <MuiThemeProvider theme={theme}>{children}</MuiThemeProvider>;
}
