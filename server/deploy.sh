#!/bin/sh
set -eu
cd "$(dirname "$0")"
docker compose -f compose.yaml up -d --build --wait rooms
docker compose -f compose.yaml port rooms 8787
