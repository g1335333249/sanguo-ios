#!/bin/sh
set -eu
cd "$(dirname "$0")"
docker compose version >/dev/null
if [ -n "${ROOM_DOMAIN:-}" ]; then
  export BIND_ADDR="${BIND_ADDR:-127.0.0.1}"
  docker compose -f compose.yaml --profile https up -d --build --wait
  printf '服务地址：https://%s\n' "$ROOM_DOMAIN"
else
  docker compose -f compose.yaml up -d --build --wait rooms
  printf '服务已启动。局域网客户端填写 http://服务器局域网IP:%s\n' "${PORT:-8787}"
fi
