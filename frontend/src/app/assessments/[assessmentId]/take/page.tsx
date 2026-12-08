import { type ReactElement } from "react";
import { AssessmentRunnerPage } from "@/components/student/assessment-runner-page";

export default async function TakeAssessmentPage({
  params,
  searchParams,
}: {
  params: Promise<{ assessmentId: string }>;
  searchParams: Promise<{ attemptId?: string }>;
}): Promise<ReactElement> {
  const { assessmentId } = await params;
  const { attemptId } = await searchParams;
  return <AssessmentRunnerPage assessmentId={assessmentId} initialAttemptId={attemptId ?? null} />;
}
