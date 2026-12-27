#!/usr/bin/env bash
set -euo pipefail
exec /usr/bin/sudo -n /usr/bin/python3 -I /opt/22408-ai/deploy/k3s/deploy_gateway.py "${SSH_ORIGINAL_COMMAND-}"
