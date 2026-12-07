import type { Metadata } from "next";
import type { ReactElement } from "react";
import { Typography } from "@mui/material";

export const metadata: Metadata = {
  title: "Terms and Conditions",
  alternates: { canonical: "/legal/terms" },
};

export default function Page(): ReactElement {
  return (
    <article>
      <Typography variant="h3" component="h1">Terms and Conditions</Typography>
      <Typography variant="h5" component="h2" sx={{ mt: 4, mb: 1 }}>Using EdBook</Typography>
      <Typography>
        These terms apply when you use EdBook to manage or participate in an education workspace. Use the account assigned to you and access only the classes, branches and records your institution authorises you to use.
      </Typography>
      <Typography variant="h5" component="h2" sx={{ mt: 4, mb: 1 }}>Account responsibilities</Typography>
      <Typography>
        Keep your sign-in details and verification links private. Tell your institution or EdBook support if someone else may have gained access to your account.
      </Typography>
      <Typography variant="h5" component="h2" sx={{ mt: 4, mb: 1 }}>Educational content and records</Typography>
      <Typography>
        Share materials you have permission to use. Staff should check the accuracy of the records they enter and share student information only with authorised recipients.
      </Typography>
      <Typography variant="h5" component="h2" sx={{ mt: 4, mb: 1 }}>Acceptable use</Typography>
      <Typography>
        Do not use EdBook to send unsolicited messages, impersonate others, disrupt the service or obtain access to someone else’s records. Contact support to report misuse or ask about these terms.
      </Typography>
    </article>
  );
}
