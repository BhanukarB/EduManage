"use client";

import type { ReactElement } from "react";
import { Button, Stack } from "@mui/material";
import CheckOutlined from "@mui/icons-material/CheckOutlined";
import CloseOutlined from "@mui/icons-material/CloseOutlined";
import EditOutlined from "@mui/icons-material/EditOutlined";

export function AiQuestionActions({
  verificationStatus,
  canManage,
  canVerify,
  busy,
  onEdit,
  onVerify,
  onReject,
}: {
  verificationStatus: number;
  canManage: boolean;
  canVerify: boolean;
  busy: boolean;
  onEdit: () => void;
  onVerify: () => void;
  onReject: () => void;
}): ReactElement | null {
  if (!canManage && !canVerify) return null;

  return (
    <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap justifyContent="flex-end">
      {canManage && (
        <Button
          size="small"
          variant="outlined"
          startIcon={<EditOutlined fontSize="small" />}
          disabled={busy}
          onClick={onEdit}
        >
          Edit
        </Button>
      )}
      {canVerify && verificationStatus !== 1 && (
        <Button
          size="small"
          variant="outlined"
          color="success"
          startIcon={<CheckOutlined fontSize="small" />}
          disabled={busy}
          onClick={onVerify}
        >
          Verify
        </Button>
      )}
      {canVerify && verificationStatus !== 2 && (
        <Button
          size="small"
          variant="outlined"
          color="error"
          startIcon={<CloseOutlined fontSize="small" />}
          disabled={busy}
          onClick={onReject}
        >
          Reject
        </Button>
      )}
    </Stack>
  );
}
