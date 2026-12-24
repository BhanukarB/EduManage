"use client";

import { useState, type ReactElement } from "react";
import { Alert, Box, Button, CircularProgress, Stack, Typography } from "@mui/material";
import ChevronLeft from "@mui/icons-material/ChevronLeft";
import ChevronRight from "@mui/icons-material/ChevronRight";
import { useApi } from "@/lib/use-api";

interface CalendarProps {
  path: string;
  subjectId: string;
  subjectName?: string;
}

export function AttendanceCalendar({ path, subjectId, subjectName }: CalendarProps): ReactElement {
  const [month, setMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const year = month.getFullYear();
  const index = month.getMonth();
  const last = new Date(year, index + 1, 0);
  const startDate = month.toLocaleDateString("en-CA");
  const endDate = last.toLocaleDateString("en-CA");
  const url = path + "?" + new URLSearchParams({ subjectId, startDate, endDate });
  const { data, loading, error } = useApi<{ presentDates: string[] }>(url, {
    fallbackError: "Could not load attendance.",
  });

  return <Box component="section" aria-label="Attendance calendar" sx={{ mb: 2 }}>
    <Typography variant="h6">Attendance{subjectName && ` · ${subjectName}`}</Typography>
    <Stack direction="row" alignItems="center" justifyContent="space-between" my={1}>
      <Button aria-label="Previous month" onClick={() => setMonth(new Date(year, index - 1, 1))}><ChevronLeft sx={{ display: { sm: "none" } }} /><Box component="span" sx={{ display: { xs: "none", sm: "inline" } }}>Previous month</Box></Button>
      <Typography aria-live="polite">{month.toLocaleString(undefined, { month: "long", year: "numeric" })}</Typography>
      <Button aria-label="Next month" disabled={last >= new Date() || endDate === new Date().toLocaleDateString("en-CA")}
        onClick={() => setMonth(new Date(year, index + 1, 1))}><ChevronRight sx={{ display: { sm: "none" } }} /><Box component="span" sx={{ display: { xs: "none", sm: "inline" } }}>Next month</Box></Button>
    </Stack>
    {error ? <Alert severity="error">{error}</Alert> : loading || !data ?
      <CircularProgress aria-label="Loading attendance" /> : <>
      <Box sx={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", textAlign: "center", gap: 0.5 }}>
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(day => <Typography variant="caption" key={day}>{day}</Typography>)}
        {Array.from({ length: last.getDate() }, (_, i) => {
          const day = i + 1;
          const iso = endDate.slice(0, 8) + String(day).padStart(2, "0");
          const present = data.presentDates?.includes(iso);
          return <Box key={day} component="time" dateTime={iso} aria-label={iso + (present ? " present" : " unmarked")}
            sx={{ gridColumnStart: day === 1 ? month.getDay() + 1 : undefined, py: 0.75, borderRadius: 1,
              bgcolor: present ? "success.light" : "action.hover" }}>{day}{present && " ✓"}</Box>;
        })}
      </Box>
      <Typography variant="caption">✓ Present · Blank days have no attendance mark.</Typography>
    </>}
  </Box>;
}
