#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
case "$1" in
  local|cloud) . "./config/$1.env" ;;
  *) echo "Expected local or cloud" >&2; exit 2 ;;
esac
export BACKEND_API_URL
shift
exec next dev "$@"
