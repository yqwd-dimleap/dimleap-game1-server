#!/usr/bin/env bash
# 一键发布：本机代码 → 测试服 1（106.53.114.153）→ 重建镜像 → 健康检查
#
#   ./deploy/deploy-test.sh              同步代码 + 重建重启 + 健康检查
#   ./deploy/deploy-test.sh --dry-run    只列出会被改动的文件，不做任何修改
#   ./deploy/deploy-test.sh --sync-only  只同步代码，不重建容器
#   ./deploy/deploy-test.sh --force-env  用本地 .env.test 覆盖服务器上的测试环境变量
#
# 与正式服 1（81.71.134.105）完全隔离：独立目录 /opt/runestone-test、
# 独立 compose 项目 runestone-test、独立数据卷，绝不触碰正式服的 .env 与数据。
# 测试服的 .env.test 只在首次部署时上传，之后以服务器上的为准。

set -euo pipefail

HOST="${DEPLOY_HOST:-ubuntu@106.53.114.153}"
KEY="${DEPLOY_KEY:-$HOME/.ssh/id_ed25519_github}"
REMOTE_DIR="${DEPLOY_DIR:-/opt/runestone-test}"
HEALTH_URL="${DEPLOY_HEALTH_URL:-http://106.53.114.153:3000/health/ready}"

DRY_RUN=0
SYNC_ONLY=0
FORCE_ENV=0
case "${1:-}" in
  -n | --dry-run) DRY_RUN=1 ;;
  --sync-only) SYNC_ONLY=1 ;;
  --force-env) FORCE_ENV=1 ;;
  -h | --help)
    sed -n '2,14p' "$0"
    exit 0
    ;;
  "")
    ;;
  *)
    echo "未知参数：$1（用 --help 查看用法）" >&2
    exit 2
    ;;
esac

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO_ROOT"

SSH_CMD=(ssh -i "$KEY" -o BatchMode=yes -o ConnectTimeout=15 -o StrictHostKeyChecking=accept-new)
EXCLUDES=(
  --exclude '.env'
  --exclude '.env.*'
  --exclude 'backups/'
  --exclude 'node_modules/'
  --exclude 'dist/'
  --exclude '.git/'
  --exclude '.tmp-imgs/'
  --exclude '._*'
  --exclude '.DS_Store'
  --exclude '.qoder*'
  --exclude '*.log'
)

section() { printf '\n==> %s\n' "$1"; }

section "0/5 检查"
echo "本机：$REPO_ROOT"
echo "目标：$HOST:$REMOTE_DIR（测试服，与正式服 81.71.134.105 隔离）"
"${SSH_CMD[@]}" "$HOST" 'echo "已连通：$(whoami)@$(hostname)"' || {
  echo "SSH 连接失败：确认 $KEY 已加入测试服 ubuntu 用户的 authorized_keys" >&2
  exit 1
}

section "1/5 准备测试环境变量"
if [ ! -f .env.test ]; then
  if [ "$DRY_RUN" = 1 ]; then
    echo "本地缺少 .env.test（正式执行时会由 deploy/test.env.example 生成）"
  else
    db_pw="$(openssl rand -hex 16)"
    root_pw="$(openssl rand -hex 16)"
    jwt_secret="$(openssl rand -hex 32)"
    sed -e "s|__GENERATED_DB_PASSWORD__|$db_pw|g" \
      -e "s|__GENERATED_ROOT_PASSWORD__|$root_pw|g" \
      -e "s|__GENERATED_JWT__|$jwt_secret|g" \
      deploy/test.env.example >.env.test
    chmod 600 .env.test
    echo "已生成 .env.test（随机数据库密码与 JWT 密钥，仅本机保存，不入库）"
  fi
fi

section "2/5 同步代码"
"${SSH_CMD[@]}" "$HOST" "sudo -n mkdir -p $REMOTE_DIR && sudo -n chown \$(id -u):\$(id -g) $REMOTE_DIR"
rsync_flags=(-a --delete --itemize-changes "${EXCLUDES[@]}")
[ "$DRY_RUN" = 1 ] && rsync_flags+=(-n)
rsync "${rsync_flags[@]}" -e "${SSH_CMD[*]}" ./ "$HOST:$REMOTE_DIR/"

if [ "$DRY_RUN" = 1 ]; then
  echo "（dry-run 结束，未做任何改动）"
  exit 0
fi

section "3/5 上传测试环境变量"
if [ "$FORCE_ENV" = 1 ]; then
  scp -q -i "$KEY" -o StrictHostKeyChecking=accept-new .env.test "$HOST:$REMOTE_DIR/.env.test"
  echo "已用本地 .env.test 覆盖服务器配置"
else
  if "${SSH_CMD[@]}" "$HOST" "test -f $REMOTE_DIR/.env.test"; then
    echo "服务器已存在 .env.test，保持不动（需要覆盖请加 --force-env）"
  else
    scp -q -i "$KEY" -o StrictHostKeyChecking=accept-new .env.test "$HOST:$REMOTE_DIR/.env.test"
    echo "已首次上传 .env.test"
  fi
fi

if [ "$SYNC_ONLY" = 1 ]; then
  echo "（只同步代码，未重建容器）"
  exit 0
fi

section "4/5 检查 Docker 并重建容器"
"${SSH_CMD[@]}" "$HOST" 'set -e
if ! command -v docker >/dev/null 2>&1; then
  echo "未检测到 Docker，开始安装（get.docker.com）..."
  curl -fsSL https://get.docker.com | sudo -n sh >/tmp/docker-install.log 2>&1 || { tail -20 /tmp/docker-install.log; exit 1; }
  sudo -n usermod -aG docker "$(id -un)" || true
  echo "Docker 安装完成"
fi
sudo -n systemctl enable --now docker >/dev/null 2>&1 || true
docker --version 2>/dev/null || sudo -n docker --version
sudo -n docker compose version >/dev/null 2>&1 && echo "compose 插件就绪"'

"${SSH_CMD[@]}" "$HOST" "cd $REMOTE_DIR && chmod +x scripts/*.sh deploy/*.sh && ./scripts/compose-test.sh up -d --build 2>&1 | tail -12 && ./scripts/compose-test.sh ps"

section "5/5 健康检查"
for _ in $(seq 1 45); do
  if body="$(curl -fsS -m 5 "$HEALTH_URL" 2>/dev/null)"; then
    echo "$body"
    echo "发布成功：$HEALTH_URL"
    exit 0
  fi
  sleep 4
done

echo "公网 $HEALTH_URL 未在 180 秒内返回 200，改从服务器内部验证：" >&2
"${SSH_CMD[@]}" "$HOST" "curl -fsS -m 5 http://127.0.0.1:3000/health/ready" || {
  echo "容器内健康检查也失败，排查：ssh $HOST 'cd $REMOTE_DIR && ./scripts/compose-test.sh logs --tail=80 api'" >&2
  exit 1
}
echo "容器正常，但公网 3000 端口不通：请在腾讯云安全组放行 TCP 3000" >&2
exit 1