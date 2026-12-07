import { Container, Link as MuiLink, Stack, Typography } from "@mui/material";
import Link from "next/link";
import type { ReactElement, ReactNode } from "react";
import { BrandLockup } from "@/components/layout/brand-logo";
import { CONTACT_EMAIL } from "@/lib/seo";

interface LegalLayoutProps {
  children: ReactNode;
}

export default function LegalLayout({ children }: LegalLayoutProps): ReactElement {
  return (
    <Container component="main" maxWidth="sm" sx={{ py: { xs: 4, md: 8 } }}>
      <Stack spacing={3}>
        <Link href="/" aria-label="EdBook home" style={{ alignSelf: "flex-start", textDecoration: "none" }}>
          <BrandLockup />
        </Link>
        {children}
        <Typography variant="body2" color="text.secondary">
          Contact EdBook at <MuiLink href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</MuiLink>.
        </Typography>
      </Stack>
    </Container>
  );
}
