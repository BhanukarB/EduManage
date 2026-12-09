"use client";

import { useState, type ReactElement } from "react";
import { Avatar, Box, Button, Collapse, FormControlLabel, ListItem, ListItemText, MenuItem, Stack, Switch, TextField, Typography } from "@mui/material";
import ExpandMoreOutlined from "@mui/icons-material/ExpandMoreOutlined";
import type { Branch, Staff } from "@/types/domain";
import { statusLabel } from "@/lib/formatters";

interface StaffListRowProps {
  person: Staff;
  branches: Pick<Branch, "id" | "branchName">[];
  disabled?: boolean;
  onDesignationChange: (person: Staff, value: string) => void;
  onBranchChange: (person: Staff, branchId: string | null) => void;
  onStatusChange: (person: Staff, status: number) => void;
  onManageRoles?: (person: Staff) => void;
  onEditDetails?: (person: Staff) => void;
  branchScoped?: boolean;
}

export function StaffListRow({ person, branches, disabled = false, onDesignationChange, onBranchChange, onStatusChange, onManageRoles, onEditDetails, branchScoped = false }: StaffListRowProps): ReactElement {
  const [contactOpen, setContactOpen] = useState(false);
  const compactContact = branchScoped || Boolean(onEditDetails);
  const branchName = person.branchId ? branches.find((branch) => branch.id === person.branchId)?.branchName : null;

  return <ListItem disableGutters sx={{ display: "block", py: 1, mb: 1 }}>
    <Stack spacing={1.5} sx={{ p: { xs: 1.5, sm: 2 }, border: "1px solid", borderColor: "divider", borderRadius: "12px", bgcolor: "background.paper" }}>
      <Stack direction="row" spacing={1.5} useFlexGap flexWrap="wrap" alignItems="center">
        <Avatar sx={{ bgcolor: "primary.light", color: "primary.dark", width: 40, height: 40 }}>{person.firstName.charAt(0).toUpperCase()}</Avatar>
        <ListItemText
          sx={{ flex: "1 1 12rem", minWidth: 0, overflowWrap: "anywhere" }}
          primary={<Typography fontWeight={600}>{`${person.firstName} ${person.lastName}`}</Typography>}
          secondary={compactContact
            ? [person.designation || "Staff member", branchName].filter(Boolean).join(" · ")
            : [person.emailId, person.phoneNumber].filter(Boolean).join(" · ")}
        />
        <FormControlLabel sx={{ mr: 0, flexShrink: 0 }} control={<Switch checked={person.status === 1} disabled={disabled} onChange={(_, checked) => onStatusChange(person, checked ? 1 : 0)} />} label={statusLabel(person.status)} />
      </Stack>
      {compactContact && (
        <Box>
          <Button
            size="small"
            variant="text"
            endIcon={<ExpandMoreOutlined sx={{ transform: contactOpen ? "rotate(180deg)" : "none", transition: "transform 0.2s" }} />}
            onClick={() => setContactOpen((prev) => !prev)}
            sx={{ px: 0, textTransform: "none" }}
          >
            {contactOpen ? "Hide contact details" : "Contact details"}
          </Button>
          <Collapse in={contactOpen}>
            <Stack direction={{ xs: "column", sm: "row" }} spacing={2} sx={{ pt: 1, pl: 0.5 }}>
              <Box>
                <Typography variant="caption" color="text.secondary" display="block">Email</Typography>
                <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>{person.emailId || "Not provided"}</Typography>
              </Box>
              <Box>
                <Typography variant="caption" color="text.secondary" display="block">Phone</Typography>
                <Typography variant="body2">{person.phoneNumber || "Not provided"}</Typography>
              </Box>
            </Stack>
          </Collapse>
        </Box>
      )}
      {!compactContact && <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
        <TextField size="small" label="Designation" defaultValue={person.designation} onBlur={(event) => onDesignationChange(person, event.target.value)} helperText="Changes save when you leave this field." sx={{ flex: 1, minWidth: 0 }} />
        {!onManageRoles && <TextField select size="small" label="Branch" value={person.branchId ?? ""} onChange={(event) => onBranchChange(person, event.target.value || null)} sx={{ flex: 1, minWidth: 0 }}>
          <MenuItem value="">No branch</MenuItem>{branches.map((branch) => <MenuItem key={branch.id} value={branch.id}>{branch.branchName}</MenuItem>)}
        </TextField>}
      </Stack>}
      {(onManageRoles || onEditDetails) && (
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
          {onManageRoles && (
            <Button size="small" variant="outlined" disabled={disabled} onClick={() => onManageRoles(person)}>
              Manage Responsibilities
            </Button>
          )}
          {onEditDetails && (
            <Button size="small" variant="outlined" disabled={disabled} onClick={() => onEditDetails(person)}>
              Edit Designation
            </Button>
          )}
        </Stack>
      )}
    </Stack>
  </ListItem>;
}
