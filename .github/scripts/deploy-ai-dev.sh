#!/usr/bin/env bash
set -euo pipefail
[[ "${SHA:-}" =~ ^[0-9a-f]{40}$ ]] || exit 1
exec 9>/var/lock/edbook-deploy.lock
flock -w 600 9
RUNTIME=/etc/edumanage/ai.env
MIGRATION=/etc/edumanage/ai-migration.env
CA=/etc/edumanage/certs/rds-ca.pem
for f in "$RUNTIME" "$MIGRATION" "$CA"; do
  test -s "$f" || { echo "Missing deployment configuration: $f"; exit 1; }
done
for key in AI_TENANT_DATABASE_URL AI_WRITER_DATABASE_URL AI_BUCKET AI_QUEUE_URL; do
  grep -Eq "^$key=.+$" "$RUNTIME" || { echo "Missing runtime setting: $key"; exit 1; }
done
grep -Eq '^DATABASE_URL=.+$' "$MIGRATION" || { echo 'Missing migration DATABASE_URL'; exit 1; }
docker network inspect edumanage-net >/dev/null
ECR=108873815385.dkr.ecr.ap-southeast-2.amazonaws.com/education-dev-backend
IMAGE="$ECR:ai_service-$SHA"
NAME=edumanage-ai
BACKUP=edumanage-ai-previous
if docker inspect "$BACKUP" >/dev/null 2>&1; then
  echo "Previous deployment recovery is pending; inspect $BACKUP before retrying."
  exit 1
fi
test "$(df -Pm / | awk 'NR==2 {print $4}')" -ge 1500 || { echo 'Insufficient free disk space'; exit 1; }
aws ecr get-login-password --region ap-southeast-2 | docker login --username AWS --password-stdin "${ECR%/*}"
trap 'docker logout "${ECR%/*}" >/dev/null 2>&1 || true' EXIT
# The host role reads one shared Secrets Manager record used by both runtimes.
runtime_args=(--env-file "$RUNTIME")
secret_arn=$(sed -n 's/^AI_INFERENCE_SECRET_ARN=//p' "$RUNTIME")
if [[ -n "$secret_arn" ]]; then
  umask 077
  secret_env=$(mktemp /run/edbook-inference.XXXXXX)
  trap 'rm -f "$secret_env"; docker logout "${ECR%/*}" >/dev/null 2>&1 || true' EXIT
  aws secretsmanager get-secret-value --secret-id "$secret_arn" --query SecretString --output text |
    jq -er ' . as $s | ["AI_INTERNAL_TOKEN","DEEPINFRA_API_KEY","AI_MODEL_REGISTRY"][] as $k |
      $s[$k] as $v | if ($v|type)=="string" and ($v|length)>0 and ($v|test("[\r\n]")|not)
      then "\($k)=\($v)" else error("Invalid inference secret field") end' > "$secret_env"
  runtime_args+=(--env-file "$secret_env")
fi
docker pull "$IMAGE"
docker tag "$IMAGE" edumanage-ai:"$SHA"
test "$(df -Pm / | awk 'NR==2 {print $4}')" -ge 700 || { echo 'Insufficient free disk space after pull'; exit 1; }
# Validate the runtime registry before changing the schema or stopping the previous container.
docker run --rm --network none "${runtime_args[@]}" "$IMAGE" \
  node -e "require('./dist/modules/providers/registry').loadRegistry()"
# Run only core, forward migrations. The migration owner is never passed to the application.
docker run --rm --memory 256m --network edumanage-net --env-file "$MIGRATION" \
  -e NODE_EXTRA_CA_CERTS=/certs/rds-ca.pem -v "$CA:/certs/rds-ca.pem:ro" \
  "$IMAGE" node node_modules/knex/bin/cli.js --knexfile knexfile.runtime.cjs --env development migrate:latest
old=false
if docker inspect "$NAME" >/dev/null 2>&1; then
  docker stop -t 120 "$NAME" >/dev/null
  docker rename "$NAME" "$BACKUP"
  old=true
fi
rollback() {
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  if "$old"; then
    docker rename "$BACKUP" "$NAME"
    docker start "$NAME" >/dev/null
  fi
}
if docker run -d --name "$NAME" --restart unless-stopped --network edumanage-net \
  "${runtime_args[@]}" -e AI_BACKEND_URL=http://edumanage-backend:3003/api -e AI_PORT=3004 \
  -e NODE_EXTRA_CA_CERTS=/certs/rds-ca.pem -v "$CA:/certs/rds-ca.pem:ro" \
  --memory 384m --memory-swap 640m --pids-limit 128 --stop-timeout 120 \
  -p 127.0.0.1:3004:3004 --log-opt max-size=10m --log-opt max-file=3 "$IMAGE" >/dev/null; then
  for i in $(seq 1 45); do
    if curl -fsS --max-time 5 http://127.0.0.1:3004/health >/dev/null; then
      if "$old"; then
        old_image=$(docker inspect -f '{{.Image}}' "$BACKUP")
        if [[ "$old_image" != "$(docker inspect -f '{{.Image}}' "$NAME")" ]]; then
          docker tag "$old_image" edumanage-ai:rollback
        fi
        docker rm "$BACKUP" >/dev/null
      fi
      echo "AI deployment healthy: $SHA"
      exit 0
    fi
    sleep 2
  done
fi
rollback
echo 'AI health check failed; restored previous container if present. Database migrations were not rolled back.'
exit 1
