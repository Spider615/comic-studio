#!/usr/bin/env bash
# 梦序网关 —— 跑在 Cloudflare 隧道 comic-studio.heartbeat.ren 后面。
# 由 ~/Library/LaunchAgents/ren.heartbeat.comic-studio.plist 拉起。
#
# 它**顶掉**了 scripts/run-web.sh（裸 dsh web，没有任何认证层）。两个不能
# 同时跑：端口会撞，而且 README「只有网关这一条路」那一节讲得很清楚——旁边
# 开着一扇没门禁的门，比根本没上门禁更糟。
set -euo pipefail

cd /Users/jerry/srv/comic-studio

# .env 里有三类东西，缺哪一类都是不同的坏法：
#   · 门禁自己的（MENGXU_SESSION_SECRET / PUBLIC_ORIGIN / SMTP_*）—— 缺了直接拒绝启动；
#   · 透给每个实例的模型密钥和 ffmpeg 路径（config.mjs 的 PASSTHROUGH_ENV_NAMES 白名单）；
#   · 其余的（比如 SMTP 口令）留在网关进程里，白名单不放行，实例够不着。
set -a; . ./.env; set +a

# 网关绑 127.0.0.1:10024（MENGXU_GATE_PORT），公网由 cloudflared 从回环转出去。
# 每用户的 dsh 实例在 31000+，同样只对回环开。
exec node gateway/server.mjs
