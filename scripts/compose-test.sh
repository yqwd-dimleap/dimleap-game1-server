#!/usr/bin/env bash
# 测试服专用 compose 包装：请在仓库根目录执行
set -euo pipefail

server_dir="$(cd "$(dirname "$0")/.." && pwd)"
cd "$server_dir"

if [[ -d "/Applications/Docker.app/Contents/Resources/bin" ]]; then
  export PATH="/Applications/Docker.app/Contents/Resources/bin:$PATH"
fi

# 测试服上 ubuntu 用户可能刚加入 docker 组但尚未重新登录，用 sudo -n 兜底
docker_cmd="docker"
if ! docker info >/dev/null 2>&1; then
  if sudo -n docker info >/dev/null 2>&1; then
    docker_cmd="sudo -n docker"
  fi
fi

exec $docker_cmd compose --env-file .env.test -f deploy/compose.test.yaml "$@"