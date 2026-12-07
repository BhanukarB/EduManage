import type { Metadata } from "next";
import type { ReactElement } from "react";
import { Typography } from "@mui/material";

export const metadata: Metadata = {
  title: "Privacy Policy",
  alternates: { canonical: "/legal/privacy" },
};

export default function Page(): ReactElement {
  return (
    <article>
      <Typography variant="h3" component="h1">Privacy Policy</Typography>
      <Typography variant="h5" component="h2" sx={{ mt: 4, mb: 1 }}>Information EdBook uses</Typography>
      <Typography>
        When your school or institute sets up a workspace, it can provide your name, contact details, role and class or branch membership. The records EdBook processes depend on how your institution uses the service and can include attendance, assignments and guardian updates.
      </Typography>
      <Typography variant="h5" component="h2" sx={{ mt: 4, mb: 1 }}>How information is used and shared</Typography>
      <Typography>
        EdBook uses these records to run your institution’s workspace. Staff, students and guardians can access information according to their assigned roles. EdBook uses session cookies to keep you signed in.
      </Typography>
      <Typography variant="h5" component="h2" sx={{ mt: 4, mb: 1 }}>Account email</Typography>
      <Typography>
        When an account is set up for you, EdBook can send a verification link to the email address recorded for that account. Our email delivery provider processes the recipient address and message to deliver it. If you receive an unexpected verification email, leave the link unopened and contact support.
      </Typography>
      <Typography variant="h5" component="h2" sx={{ mt: 4, mb: 1 }}>Questions about your records</Typography>
      <Typography>
        Contact your institution to review or correct an education record or request its deletion. For privacy questions about EdBook, email support with your institution’s name. Please leave passwords and student records out of your message.
      </Typography>
    </article>
  );
}
