#!/usr/bin/env bash
set -eu
source "$(dirname "$0")/ssm-common.sh"
start_tunnel 13003 AWS-StartPortForwardingSession \
  '{"portNumber":["3003"],"localPortNumber":["13003"]}'
