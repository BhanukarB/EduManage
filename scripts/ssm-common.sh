# Shared by the two foreground tunnel commands. AWS CLI honors AWS_PROFILE.
start_tunnel() {
  local port="$1" document="$2" parameters="$3" tool
  local region=ap-southeast-2 instance=i-0f4e07a56eabf63b2
  for tool in aws session-manager-plugin lsof; do
    if ! command -v "$tool" >/dev/null; then
      echo "Missing prerequisite: $tool. See README.md for setup." >&2
      return 1
    fi
  done
  if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null; then
    echo "Local port $port is in use. Close the existing listener or use the running tunnel." >&2
    return 1
  fi
  if ! aws sts get-caller-identity --region "$region" >/dev/null 2>&1; then
    echo "AWS identity check failed. Check network access, AWS_PROFILE and your AWS login." >&2
    return 1
  fi
  echo "Opening SSM tunnel on local port $port. Press Ctrl-C to close."
  exec aws ssm start-session --region "$region" --target "$instance" \
    --document-name "$document" --parameters "$parameters"
}
