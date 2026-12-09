"use client";

import { useEffect, useMemo, useState, type ReactElement } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Divider,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import DeleteOutlineOutlined from "@mui/icons-material/DeleteOutlineOutlined";
import { api, extractErrorMessage, readApi } from "@/lib/api";
import { permissionLabel } from "@/lib/formatters";
import type { Branch, Role, Staff } from "@/types/domain";

const ROLE_EXPLANATIONS: Record<string, string> = {
  branch_manager: "Manages classes, teachers, students, and daily operations at this branch.",
  teacher: "Teaches classes, takes attendance, and manages study materials and assessments.",
  staff: "Supports branch administration and day-to-day operations.",
};

function getRoleExplanation(name: string): string {
  return ROLE_EXPLANATIONS[name] ?? "Assists with branch responsibilities.";
}

function fetchRoles(userId: string): Promise<[Role[], Role[]]> {
  return Promise.all([api<Role[]>(`rbac/users/${userId}/roles`), readApi<Role[]>("rbac/branch-roles", 30_000)]);
}

interface PendingRemoval {
  roleId: string;
  roleName: string;
  branchId: string;
  branchName: string;
}

export function ManageRolesDialog({
  open,
  person,
  branches,
  onClose,
}: {
  open: boolean;
  orgId?: string;
  person: Staff | null;
  branches: Pick<Branch, "id" | "branchName">[];
  onClose: () => void;
}): ReactElement {
  const [assignments, setAssignments] = useState<Role[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [loading, setLoading] = useState(() => Boolean(open && person));
  const [saving, setSaving] = useState(false);
  const [branchId, setBranchId] = useState(() =>
    person?.branchId && branches.some((b) => b.id === person.branchId) ? person.branchId : "",
  );
  const [roleId, setRoleId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [pendingRemoval, setPendingRemoval] = useState<PendingRemoval | null>(null);

  useEffect(() => {
    if (!open || !person) return;
    let active = true;
    void fetchRoles(person.userId)
      .then(([current, available]) => {
        if (!active) return;
        setAssignments(current);
        setRoles(available.filter((role) => role.name !== "student" && role.name !== "guardian"));
        setError(null);
      })
      .catch((reason: unknown) => {
        if (active) setError(extractErrorMessage(reason, "Could not load responsibilities."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [open, person]);

  const branchResponsibilities = useMemo(() => {
    const groups = new Map<string, { branchId: string; branchName: string; items: Role[] }>();
    for (const item of assignments) {
      if (!item.branchId) continue;
      const branch = branches.find((b) => b.id === item.branchId);
      const branchName = branch?.branchName ?? "Unknown branch";
      const existing = groups.get(item.branchId);
      if (existing) {
        existing.items.push(item);
      } else {
        groups.set(item.branchId, { branchId: item.branchId, branchName, items: [item] });
      }
    }
    return [...groups.values()];
  }, [assignments, branches]);

  const assignedRoleIdsForSelectedBranch = useMemo(() => {
    if (!branchId) return new Set<string>();
    return new Set(assignments.filter((a) => a.branchId === branchId).map((a) => a.id));
  }, [assignments, branchId]);

  const availableRolesForBranch = useMemo(
    () => roles.filter((role) => !assignedRoleIdsForSelectedBranch.has(role.id)),
    [roles, assignedRoleIdsForSelectedBranch],
  );

  const selectedRole = roles.find((r) => r.id === roleId);
  const isDuplicate = Boolean(branchId && roleId && assignedRoleIdsForSelectedBranch.has(roleId));

  const handleAssign = async (): Promise<void> => {
    if (!person || !branchId || !roleId || saving || isDuplicate) return;
    setSaving(true);
    setError(null);
    setSuccessMessage(null);
    try {
      await api("rbac/assignments", {
        method: "PUT",
        body: JSON.stringify({ userId: person.userId, roleId, branchId }),
      });
      const [current, available] = await fetchRoles(person.userId);
      setAssignments(current);
      setRoles(available.filter((role) => role.name !== "student" && role.name !== "guardian"));
      setRoleId("");
      setSuccessMessage("Responsibility assigned.");
    } catch (reason: unknown) {
      setError(extractErrorMessage(reason, "Could not assign responsibility."));
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmRemove = async (): Promise<void> => {
    if (!person || !pendingRemoval || saving) return;
    setSaving(true);
    setError(null);
    setSuccessMessage(null);
    try {
      await api(`rbac/users/${person.userId}/assignments/${pendingRemoval.roleId}?branchId=${pendingRemoval.branchId}`, {
        method: "DELETE",
      });
      const [current, available] = await fetchRoles(person.userId);
      setAssignments(current);
      setRoles(available.filter((role) => role.name !== "student" && role.name !== "guardian"));
      setPendingRemoval(null);
      setSuccessMessage("Responsibility removed.");
    } catch (reason: unknown) {
      setError(extractErrorMessage(reason, "Could not remove responsibility."));
      setPendingRemoval(null);
    } finally {
      setSaving(false);
    }
  };

  const personName = person ? `${person.firstName} ${person.lastName}` : "";

  return (
    <>
      <Dialog open={open} onClose={() => !saving && onClose()} fullWidth maxWidth="sm">
        <DialogTitle component="div" sx={{ pb: 1 }}>
          <Typography variant="h6" component="h2" fontWeight={700}>
            Manage Responsibilities{personName ? ` · ${personName}` : ""}
          </Typography>
          <DialogContentText sx={{ mt: 0.5 }}>
            View or update which branches and responsibilities this staff member handles.
          </DialogContentText>
        </DialogTitle>
        <DialogContent dividers sx={{ pt: 2.5, pb: 3 }}>
          <Stack spacing={2.5}>
            {error && <Alert severity="error">{error}</Alert>}
            {successMessage && <Alert severity="success" onClose={() => setSuccessMessage(null)}>{successMessage}</Alert>}

            <Box>
              <Typography variant="subtitle1" fontWeight={700} sx={{ mb: 1 }}>
                Current responsibilities
              </Typography>
              {loading ? (
                <Stack direction="row" spacing={1.5} alignItems="center" sx={{ py: 2 }}>
                  <CircularProgress size={20} />
                  <Typography variant="body2" color="text.secondary">Loading responsibilities…</Typography>
                </Stack>
              ) : branchResponsibilities.length === 0 ? (
                <Typography variant="body2" color="text.secondary">
                  No branch responsibilities assigned yet.
                </Typography>
              ) : (
                <Stack spacing={1.5}>
                  {branchResponsibilities.map((group) => (
                    <Paper key={group.branchId} variant="outlined" sx={{ p: 1.5, borderRadius: "10px" }}>
                      <Typography variant="subtitle2" fontWeight={700} sx={{ mb: 1 }}>
                        {group.branchName}
                      </Typography>
                      <Stack spacing={1}>
                        {group.items.map((item) => {
                          const label = permissionLabel(item.name);
                          return (
                            <Stack
                              key={`${item.id}-${item.branchId}`}
                              direction="row"
                              justifyContent="space-between"
                              alignItems="center"
                              spacing={1}
                              flexWrap="wrap"
                            >
                              <Box sx={{ minWidth: 0 }}>
                                <Chip size="small" label={label} color="primary" variant="outlined" />
                                <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.5 }}>
                                  {getRoleExplanation(item.name)}
                                </Typography>
                              </Box>
                              <Button
                                size="small"
                                color="error"
                                startIcon={<DeleteOutlineOutlined />}
                                disabled={saving}
                                aria-label={`Remove ${label} from ${group.branchName}`}
                                onClick={() =>
                                  setPendingRemoval({
                                    roleId: item.id,
                                    roleName: label,
                                    branchId: group.branchId,
                                    branchName: group.branchName,
                                  })
                                }
                              >
                                Remove
                              </Button>
                            </Stack>
                          );
                        })}
                      </Stack>
                    </Paper>
                  ))}
                </Stack>
              )}
            </Box>

            <Divider />

            <Box>
              <Typography variant="subtitle1" fontWeight={700} sx={{ mb: 0.5 }}>
                Assign Responsibility
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                Choose a branch and what responsibility this person will have there.
              </Typography>
              <Stack spacing={2}>
                <TextField
                  select
                  fullWidth
                  size="small"
                  label="1. Which branch?"
                  value={branchId}
                  disabled={loading || saving || branches.length === 0}
                  onChange={(event) => {
                    setBranchId(event.target.value);
                    setRoleId("");
                    setError(null);
                  }}
                >
                  {branches.map((branch) => (
                    <MenuItem key={branch.id} value={branch.id}>
                      {branch.branchName}
                    </MenuItem>
                  ))}
                </TextField>

                <TextField
                  select
                  fullWidth
                  size="small"
                  label="2. What responsibility will this person have?"
                  value={roleId}
                  disabled={loading || saving || !branchId || availableRolesForBranch.length === 0}
                  helperText={
                    branchId && !loading && availableRolesForBranch.length === 0
                      ? "All available responsibilities at this branch are already assigned."
                      : selectedRole
                        ? getRoleExplanation(selectedRole.name)
                        : undefined
                  }
                  onChange={(event) => {
                    setRoleId(event.target.value);
                    setError(null);
                  }}
                >
                  {availableRolesForBranch.map((role) => (
                    <MenuItem key={role.id} value={role.id}>
                      {permissionLabel(role.name)}
                    </MenuItem>
                  ))}
                </TextField>

                <Button
                  variant="contained"
                  disabled={loading || saving || !branchId || !roleId || isDuplicate}
                  onClick={() => void handleAssign()}
                  sx={{ alignSelf: "flex-start" }}
                >
                  {saving ? "Assigning…" : "3. Confirm assignment"}
                </Button>
              </Stack>
            </Box>
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={onClose} disabled={saving}>Close</Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={Boolean(pendingRemoval)}
        onClose={() => !saving && setPendingRemoval(null)}
        maxWidth="xs"
        fullWidth
        aria-labelledby="remove-responsibility-title"
      >
        <DialogTitle id="remove-responsibility-title">Remove responsibility?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            {pendingRemoval
              ? `Remove ${pendingRemoval.roleName} at ${pendingRemoval.branchName} from ${personName}? They will lose access to that responsibility.`
              : ""}
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPendingRemoval(null)} disabled={saving}>Cancel</Button>
          <Button
            variant="contained"
            color="error"
            disabled={saving}
            onClick={() => void handleConfirmRemove()}
          >
            {saving ? "Removing…" : "Remove"}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
