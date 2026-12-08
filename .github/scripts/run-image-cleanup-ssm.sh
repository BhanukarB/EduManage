#!/usr/bin/env bash
# Run only after a successful EC2 deployment. Failure is reported separately from deployment.
set -euo pipefail
: "${INSTANCE:?Missing EC2 instance ID}"
script=.github/scripts/cleanup-edbook-images.sh
bash -n "$script"
PARAMS=$(jq -cn --rawfile script "$script" '{commands:[("bash -s -- --apply <<\u0027EDBOOK_CLEANUP\u0027\n"+$script+"\nEDBOOK_CLEANUP")],executionTimeout:["900"]}')
ID=$(aws ssm send-command --instance-ids "$INSTANCE" --document-name AWS-RunShellScript --parameters "$PARAMS" --query Command.CommandId --output text)
echo "Image cleanup SSM command: $ID"
for i in $(seq 1 105); do
  STATUS=$(aws ssm get-command-invocation --command-id "$ID" --instance-id "$INSTANCE" --query Status --output text 2>/dev/null || true)
  case "$STATUS" in
    Success|Failed|Cancelled|TimedOut|Cancelling)
      aws ssm get-command-invocation --command-id "$ID" --instance-id "$INSTANCE" --query '{stdout:StandardOutputContent,stderr:StandardErrorContent}' --output json
      if [[ "$STATUS" == Success ]]; then exit 0; fi
      echo "::warning::EdBook image maintenance ended with $STATUS; inspect the SSM command."
      exit 1;;
  esac
  sleep 10
done
echo "::warning::Image maintenance status could not be confirmed; inspect SSM command $ID."
exit 1
