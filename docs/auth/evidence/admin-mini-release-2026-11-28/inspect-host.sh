#!/usr/bin/env bash
set -euo pipefail
# Run via the cloud console if the host still accepts no SSH sessions.
# Stop only the compose frontend build belonging to this release.
# Do not stop the application, postgres, redis or nginx containers.
release_dir=/data/backups/admin-mini-21e78da8-20261128
uptime
free -m
ps -eo pid,ppid,comm,rss,args --sort=-rss | head -18
if [ -f "$release_dir/build-frontend.log" ]; then tail -30 "$release_dir/build-frontend.log"; fi
printf '\nRunning containers:\n'
docker ps --format 'table {{.Names}}\t{{.Status}}'
printf '\nReview the frontend build PIDs before terminating that build.\n'
printf 'No cache, image or volume cleanup is required.\n'
