#!/usr/bin/env bash
# 短剧梦工厂 —— dsh web，跑在 Cloudflare 隧道 data-service 后面。
# 由 ~/Library/LaunchAgents/ren.heartbeat.comic-studio.plist 拉起。
set -euo pipefail

cd /Users/jerry/srv/comic-studio

# .env 里是两把 key + ffmpeg 路径 + MinIO 连接。缺了它 ark / ffmpeg 全瘸。
set -a; . ./.env; set +a

# --host 只能是 127.0.0.1：dsh web 明确拒绝 --host 0.0.0.0
#   （"intentionally unsupported until remote access has an authentication layer"）。
#   公网访问由 cloudflared 隧道从本机 loopback 转出去。
# --trusted-host 必须给：/api 上有一道 browser-trust fence，逐个请求比对 Host 头，
#   非 loopback 且不在 trustedHosts 里的一律 403 —— 隧道过来的 Host 是
#   comic-studio.heartbeat.ren，不声明的话前端一个接口都调不通（WebSocket 握手同理）。
exec ./node_modules/.bin/dsh web \
  --host 127.0.0.1 \
  --port "${COMIC_STUDIO_PORT:-10024}" \
  --trusted-host comic-studio.heartbeat.ren
