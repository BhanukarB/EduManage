#!/usr/bin/env bash
set -eu
source "$(dirname "$0")/ssm-common.sh"
start_tunnel 5433 AWS-StartPortForwardingSessionToRemoteHost \
  '{"host":["education-dev-db.cf2w2iogkmi6.ap-southeast-2.rds.amazonaws.com"],"portNumber":["5432"],"localPortNumber":["5433"]}'
