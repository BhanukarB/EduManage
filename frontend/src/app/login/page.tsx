import type { Metadata } from "next";
import LoginPage from "@/components/auth/login-page";

export const metadata: Metadata = {
  title: "Sign In",
  description:
    "Sign in to your EdBook workspace for schools, coaching institutes, teachers, students, and guardians.",
  alternates: {
    canonical: "/login",
  },
};

export default LoginPage;
