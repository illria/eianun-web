#!/bin/sh
# Alpine/OpenRC bootstrap. The only network trust root is GitHub over HTTPS;
# this installer does not claim independent signature verification.
set -eu
fail() { echo "EIANUN 安装失败：$*" >&2; exit 1; }
[ "$(id -u)" -eq 0 ] || fail '请使用 root 执行。'
command -v apk >/dev/null 2>&1 || fail '需要 Alpine Linux。'
command -v rc-service >/dev/null 2>&1 || fail '需要 OpenRC。'

# Keep prior directory and port unless explicitly overridden; new installs bind
# to loopback for a TLS reverse proxy/tunnel. Direct access is opt-in.
DIR_OVERRIDE=${EIANUN_WEB_DIR:-}
PORT_OVERRIDE=${EIANUN_WEB_PORT:-}
BIND_OVERRIDE=${EIANUN_WEB_BIND:-}
[ ! -f /etc/conf.d/eianun-web ] || . /etc/conf.d/eianun-web
EIANUN_WEB_DIR=${DIR_OVERRIDE:-${EIANUN_WEB_DIR:-/opt/eianun-web}}
EIANUN_WEB_PORT=${PORT_OVERRIDE:-${EIANUN_WEB_PORT:-9191}}
EIANUN_WEB_BIND=${BIND_OVERRIDE:-${EIANUN_WEB_BIND:-127.0.0.1}}
case "$EIANUN_WEB_DIR" in /*) ;; *) fail '安装目录必须是绝对路径。' ;; esac
case "$EIANUN_WEB_DIR" in /|*/|*/../*|*/..|*/./*|*/.|*//*|*[!A-Za-z0-9_./-]*) fail '安装目录无效。' ;; esac
case "$EIANUN_WEB_PORT" in ''|*[!0-9]*) fail '端口无效。' ;; esac
[ "$EIANUN_WEB_PORT" -ge 1 ] && [ "$EIANUN_WEB_PORT" -le 65535 ] || fail '端口无效。'
case "$EIANUN_WEB_BIND" in 127.0.0.1|0.0.0.0) ;; *) fail '监听地址仅支持 127.0.0.1 或 0.0.0.0。' ;; esac

apk add --no-cache ca-certificates busybox-extras >/dev/null
command -v wget >/dev/null 2>&1 || apk add --no-cache wget >/dev/null
[ -x /bin/busybox-extras ] || fail 'BusyBox HTTP 服务不可用。'
if ! id eianun-web >/dev/null 2>&1; then
  addgroup -S eianun-web
  adduser -S -D -H -s /sbin/nologin -G eianun-web eianun-web
fi
TMP_DIR=$(mktemp -d /tmp/eianun-web-install.XXXXXX)
trap 'rm -rf "$TMP_DIR"' EXIT
trap 'exit 1' INT TERM HUP
umask 022

# Resolve main once; fetch script at an immutable commit. The caller may also
# pin their reviewed source SHA through EIANUN_WEB_SOURCE_COMMIT.
SOURCE_COMMIT=${EIANUN_WEB_SOURCE_COMMIT:-}
if [ -z "$SOURCE_COMMIT" ]; then
  wget -qO "$TMP_DIR/ref.json" 'https://api.github.com/repos/illria/eianun-web/git/ref/heads/main' || fail '无法读取安装源码版本。'
  SOURCE_COMMIT=$(sed -n 's/^[[:space:]]*"sha"[[:space:]]*:[[:space:]]*"\([a-f0-9]*\)".*/\1/p' "$TMP_DIR/ref.json" | head -n 1)
fi
case "$SOURCE_COMMIT" in ''|*[!a-f0-9]*) fail '安装源码 SHA 无效。' ;; esac
[ "${#SOURCE_COMMIT}" -eq 40 ] || fail '安装源码 SHA 长度不正确。'
wget -qO "$TMP_DIR/update.raw" "https://raw.githubusercontent.com/illria/eianun-web/${SOURCE_COMMIT}/server/eianun-web-update.sh" || fail '下载更新器失败。'
tr -d '\r' < "$TMP_DIR/update.raw" > "$TMP_DIR/update"
[ -s "$TMP_DIR/update" ] && sh -n "$TMP_DIR/update" || fail '更新器无效。'

cat > "$TMP_DIR/conf" <<CONF
EIANUN_WEB_DIR="$EIANUN_WEB_DIR"
EIANUN_WEB_PORT="$EIANUN_WEB_PORT"
EIANUN_WEB_BIND="$EIANUN_WEB_BIND"
CONF
cat > "$TMP_DIR/service" <<'SERVICE'
#!/sbin/openrc-run
: "${EIANUN_WEB_DIR:=/opt/eianun-web}"
: "${EIANUN_WEB_PORT:=9191}"
: "${EIANUN_WEB_BIND:=127.0.0.1}"
command="/bin/busybox-extras"
command_args="httpd -f -p ${EIANUN_WEB_BIND}:${EIANUN_WEB_PORT} -h ${EIANUN_WEB_DIR}"
command_user="eianun-web:eianun-web"
command_background="yes"
pidfile="/run/eianun-web.pid"
depend() { need net; }
SERVICE
sh -n "$TMP_DIR/service" || fail '服务配置语法错误。'

# Validate and switch site files first, before overwriting the installed service
# or updater. Existing service receives the updater's own health/rollback gate.
export EIANUN_WEB_DIR EIANUN_WEB_PORT EIANUN_WEB_BIND
sh "$TMP_DIR/update" || fail '静态站点更新失败，服务配置未替换。'

for item in /etc/conf.d/eianun-web /etc/init.d/eianun-web /usr/local/sbin/eianun-web-update; do
  [ ! -e "$item" ] || cp -p "$item" "$TMP_DIR/old-$(echo "$item" | tr / _)"
done
restore() {
  for item in /etc/conf.d/eianun-web /etc/init.d/eianun-web /usr/local/sbin/eianun-web-update; do
    previous="$TMP_DIR/old-$(echo "$item" | tr / _)"
    if [ -e "$previous" ]; then cp -p "$previous" "$item"; else rm -f "$item"; fi
  done
}
mkdir -p /usr/local/sbin
install -m 0755 "$TMP_DIR/update" /usr/local/sbin/eianun-web-update
install -m 0644 "$TMP_DIR/conf" /etc/conf.d/eianun-web
install -m 0755 "$TMP_DIR/service" /etc/init.d/eianun-web
if rc-service eianun-web status >/dev/null 2>&1; then
  if ! rc-service eianun-web restart; then restore; rc-service eianun-web restart || true; fail '服务重启失败，已恢复原配置。'; fi
else
  if ! rc-service eianun-web start; then restore; fail '服务启动失败。'; fi
fi
SOURCE_SHA=$(cat "$EIANUN_WEB_DIR/RELEASE")
HEALTH=0
for attempt in 1 2 3 4 5; do
  if wget -qO "$TMP_DIR/health" "http://127.0.0.1:$EIANUN_WEB_PORT/RELEASE" && [ "$(cat "$TMP_DIR/health")" = "$SOURCE_SHA" ]; then HEALTH=1; break; fi
  sleep 1
done
if [ "$HEALTH" -ne 1 ]; then
  rc-service eianun-web stop || true
  restore
  if [ -x /etc/init.d/eianun-web ]; then rc-service eianun-web start || true; fi
  fail 'HTTP 健康检查失败，已尝试恢复旧服务配置。'
fi
rc-update add eianun-web default >/dev/null 2>&1 || fail '服务已运行，但注册开机自启失败。'
echo "EIANUN 已安装并通过版本健康检查：http://${EIANUN_WEB_BIND}:${EIANUN_WEB_PORT}"
[ "$EIANUN_WEB_BIND" != 127.0.0.1 ] || echo '默认仅本机访问，请通过现有 TLS 反向代理或 Tunnel 对外提供 HTTPS。'
