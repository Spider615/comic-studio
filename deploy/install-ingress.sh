#!/usr/bin/env bash
# 把 comic-studio 的 ingress 规则装进 /etc/cloudflared/config.yml 并重启隧道。
# 需要 sudo（/etc/cloudflared 是 root:wheel）。可重复执行：已装过会直接退出。
#
#   sudo bash /Users/jerry/srv/comic-studio/deploy/install-ingress.sh
#
# 它读的 deploy/cloudflared-config.yml **不在仓库里**（.gitignore 挡着）：那份
# 文件列着这台机器上全部域名和它们的内网端口，而这个仓库是公开的。新机器上先
# 把现网的 /etc/cloudflared/config.yml 拷过来当底本，加上下面这两行再跑：
#
#   - hostname: comic-studio.heartbeat.ren
#     service: http://localhost:10024   # 网关（不是裸 dsh web，见 scripts/run-gate.sh）
set -euo pipefail

STAGED=/Users/jerry/srv/comic-studio/deploy/cloudflared-config.yml
LIVE=/etc/cloudflared/config.yml
HOST=comic-studio.heartbeat.ren

[[ $EUID -eq 0 ]] || { echo "要用 sudo 跑：sudo bash $0"; exit 1; }
[[ -f $STAGED ]] || { echo "找不到 $STAGED"; exit 1; }

if grep -q "$HOST" "$LIVE"; then
  echo "✓ $LIVE 里已经有 $HOST，无需改动"
  exit 0
fi

# 这条隧道上驮着另外 15 个域名，改坏了全挂 —— 先备份，再校验，最后才重启。
BAK="$LIVE.bak.$(date +%Y%m%d-%H%M%S)"
cp -p "$LIVE" "$BAK"
echo "已备份 → $BAK"

install -m 0644 -o root -g wheel "$STAGED" "$LIVE"

# 语法 + ingress 规则校验。不过就地回滚，绝不带着坏配置重启。
if ! /opt/homebrew/bin/cloudflared tunnel --config "$LIVE" ingress validate; then
  echo "✗ ingress 校验失败，已回滚"
  cp -p "$BAK" "$LIVE"
  exit 1
fi

# 确认新规则解析到本机 10024
/opt/homebrew/bin/cloudflared tunnel --config "$LIVE" ingress rule "https://$HOST"

launchctl kickstart -k system/com.cloudflare.cloudflared
echo "✓ cloudflared 已重启"

sleep 5
echo "--- 隧道最近日志 ---"
tail -5 /Library/Logs/com.cloudflare.cloudflared.err.log 2>/dev/null || true
