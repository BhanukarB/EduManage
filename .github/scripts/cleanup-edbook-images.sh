#!/usr/bin/env bash
# Remove obsolete EdBook release images only; never remove containers, volumes or registry images.
set -euo pipefail
mode="${1:---dry-run}"
case "$mode" in --dry-run|--apply) ;; *) echo "Usage: $0 --dry-run|--apply" >&2; exit 2;; esac
exec 9>/var/lock/edbook-deploy.lock
flock -w 600 9
ECR=108873815385.dkr.ecr.ap-southeast-2.amazonaws.com/education-dev-backend
declare -A keep=() managed=() unknown=() refs=()
for app in backend frontend ai; do
  name=edumanage-$app
  current=$(docker inspect -f '{{.Image}}' "$name")
  running=$(docker inspect -f '{{.State.Running}}' "$name")
  rollback=$(docker image inspect -f '{{.Id}}' "$name:rollback")
  [[ "$running" == true && "$current" != "$rollback" ]] || { echo "Refusing cleanup: $name needs running and distinct rollback images"; exit 1; }
  keep["$current"]=1
  keep["$rollback"]=1
  echo "Protected $name current=$current rollback=$rollback"
done
for endpoint in http://127.0.0.1:3000/ http://127.0.0.1:3003/docs-json http://127.0.0.1:3004/health; do
  curl -fsS --max-time 10 "$endpoint" >/dev/null
done
# Include stopped and unrelated containers in protection.
containers=$(docker ps -aq)
for c in $containers; do
  image=$(docker inspect -f '{{.Image}}' "$c")
  keep["$image"]=1
done
inventory=$(docker image ls --no-trunc --format '{{.Repository}} {{.Tag}} {{.ID}}')
while read -r repo tag id; do
  [[ -n "$id" ]] || continue
  if [[ "$repo" =~ ^edumanage-(frontend|backend|ai)$ && ( "$tag" =~ ^[0-9a-f]{40}$ || "$tag" == dev ) ]] ||
     [[ "$repo" == "$ECR" && "$tag" =~ ^(frontend|backend|ai_service)-[0-9a-f]{40}$ ]]; then
    managed["$id"]=1
    refs["$id"]+=" $repo:$tag"
  else
    unknown["$id"]=1
  fi
done <<< "$inventory"
count=0
failures=0
df -h /
for id in "${!managed[@]}"; do
  [[ -z "${keep[$id]:-}" && -z "${unknown[$id]:-}" ]] || continue
  count=$((count+1))
  if [[ "$mode" == --apply ]]; then
    for ref in ${refs[$id]}; do
      # No force; do not remove parent images. Docker also rejects removal of in-use images.
      if ! docker image rm --no-prune "$ref" >/dev/null; then
        echo "Warning: could not remove $ref" >&2
        failures=$((failures+1))
      fi
    done
  fi
done
echo "$mode: $count obsolete image IDs selected, $failures removal errors"
for app in backend frontend ai; do
  docker inspect -f '{{.Name}} {{.State.Running}} {{.Image}}' "edumanage-$app"
  docker image inspect -f '{{.Id}}' "edumanage-$app:rollback"
done
df -h /
[[ "$failures" == 0 ]]
