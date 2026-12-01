"use client";

import { useEffect, useRef, type ReactElement } from "react";
import { Box, Divider, IconButton, Paper, Stack, Tooltip, Typography } from "@mui/material";
import FormatBoldOutlined from "@mui/icons-material/FormatBoldOutlined";
import FormatClearOutlined from "@mui/icons-material/FormatClearOutlined";
import FormatItalicOutlined from "@mui/icons-material/FormatItalicOutlined";
import FormatListBulletedOutlined from "@mui/icons-material/FormatListBulletedOutlined";
import FormatListNumberedOutlined from "@mui/icons-material/FormatListNumberedOutlined";
import FormatUnderlinedOutlined from "@mui/icons-material/FormatUnderlinedOutlined";
import TitleOutlined from "@mui/icons-material/TitleOutlined";
import { htmlToPlainText } from "@/lib/sanitize-html";

export interface RichTextEditorProps {
  label?: string;
  value: string;
  placeholder?: string;
  disabled?: boolean;
  onChange: (html: string) => void;
}

export function RichTextEditor({
  label,
  value,
  placeholder = "Write formatted details about your organisation...",
  disabled = false,
  onChange,
}: RichTextEditorProps): ReactElement {
  const editorRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    if (el.innerHTML !== value) {
      el.innerHTML = value;
    }
  }, [value]);

  function exec(command: string, commandValue?: string): void {
    if (disabled) return;
    editorRef.current?.focus();
    document.execCommand(command, false, commandValue);
    if (editorRef.current) {
      onChange(editorRef.current.innerHTML);
    }
  }

  const plainText = htmlToPlainText(value);
  const wordCount = plainText ? plainText.split(/\s+/).filter(Boolean).length : 0;

  return (
    <Box>
      {label && (
        <Typography variant="body2" fontWeight={600} sx={{ mb: 0.75 }}>
          {label}
        </Typography>
      )}
      <Paper variant="outlined" sx={{ overflow: "hidden", bgcolor: "background.paper" }}>
        <Stack
          direction="row"
          flexWrap="wrap"
          alignItems="center"
          spacing={0.5}
          sx={{ px: 1.5, py: 0.75, bgcolor: "action.hover" }}
        >
          <Tooltip title="Heading">
            <span>
              <IconButton size="small" aria-label="Heading" disabled={disabled} onClick={() => exec("formatBlock", "H3")}>
                <TitleOutlined fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
          <Tooltip title="Paragraph">
            <span>
              <IconButton
                size="small"
                aria-label="Paragraph"
                disabled={disabled}
                onClick={() => exec("formatBlock", "P")}
                sx={{ fontSize: 12, fontWeight: 700, px: 1 }}
              >
                P
              </IconButton>
            </span>
          </Tooltip>
          <Divider orientation="vertical" flexItem sx={{ mx: 0.5 }} />
          <Tooltip title="Bold">
            <span>
              <IconButton size="small" aria-label="Bold" disabled={disabled} onClick={() => exec("bold")}>
                <FormatBoldOutlined fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
          <Tooltip title="Italic">
            <span>
              <IconButton size="small" aria-label="Italic" disabled={disabled} onClick={() => exec("italic")}>
                <FormatItalicOutlined fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
          <Tooltip title="Underline">
            <span>
              <IconButton size="small" aria-label="Underline" disabled={disabled} onClick={() => exec("underline")}>
                <FormatUnderlinedOutlined fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
          <Divider orientation="vertical" flexItem sx={{ mx: 0.5 }} />
          <Tooltip title="Bullet list">
            <span>
              <IconButton
                size="small"
                aria-label="Bullet list"
                disabled={disabled}
                onClick={() => exec("insertUnorderedList")}
              >
                <FormatListBulletedOutlined fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
          <Tooltip title="Numbered list">
            <span>
              <IconButton
                size="small"
                aria-label="Numbered list"
                disabled={disabled}
                onClick={() => exec("insertOrderedList")}
              >
                <FormatListNumberedOutlined fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
          <Divider orientation="vertical" flexItem sx={{ mx: 0.5 }} />
          <Tooltip title="Clear formatting">
            <span>
              <IconButton
                size="small"
                aria-label="Clear formatting"
                disabled={disabled}
                onClick={() => exec("removeFormat")}
              >
                <FormatClearOutlined fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
        </Stack>

        <Divider />

        <Box
          ref={editorRef}
          role="textbox"
          aria-label={label ?? "Document editor"}
          aria-multiline="true"
          contentEditable={!disabled}
          suppressContentEditableWarning
          data-placeholder={placeholder}
          onInput={() => {
            if (editorRef.current) {
              onChange(editorRef.current.innerHTML);
            }
          }}
          sx={{
            minHeight: 240,
            p: { xs: 2, md: 3 },
            outline: "none",
            fontSize: "0.975rem",
            lineHeight: 1.75,
            "&:empty::before": {
              content: "attr(data-placeholder)",
              color: "text.disabled",
              pointerEvents: "none",
            },
            "& h2, & h3, & h4": { mt: 2, mb: 0.75, fontWeight: 700, lineHeight: 1.3 },
            "& p": { my: 1 },
            "& ul, & ol": { pl: 3, my: 1 },
            "& li": { mb: 0.5 },
          }}
        />

        <Divider />
        <Stack direction="row" justifyContent="flex-end" sx={{ px: 2, py: 0.75, bgcolor: "background.default" }}>
          <Typography variant="caption" color="text.secondary">
            {wordCount} {wordCount === 1 ? "word" : "words"}
          </Typography>
        </Stack>
      </Paper>
    </Box>
  );
}
