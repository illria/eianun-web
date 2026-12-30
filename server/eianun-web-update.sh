#!/bin/sh
# Downloads a fixed gh-pages commit, checks its exact file list and hashes,
# switches releases atomically after the first legacy-directory migration.
set -eu

fail() { echo "EIANUN 更新失败：$*" >&2; exit 1; }
[ "$(id -u)" -eq 0 ] || fail '请使用 root 执行。'

# Preserve explicit settings supplied by the root caller; otherwise read OpenRC.
DIR_OVERRIDE=${EIANUN_WEB_DIR:-}
PORT_OVERRIDE=${EIANUN_WEB_PORT:-}
BIND_OVERRIDE=${EIANUN_WEB_BIND:-}
[ ! -f /etc/conf.d/eianun-web ] || . /etc/conf.d/eianun-web
BASE_DIR=${DIR_OVERRIDE:-${EIANUN_WEB_DIR:-/opt/eianun-web}}
PORT=${PORT_OVERRIDE:-${EIANUN_WEB_PORT:-9191}}
BIND=${BIND_OVERRIDE:-${EIANUN_WEB_BIND:-127.0.0.1}}
case "$BASE_DIR" in /*) ;; *) fail '安装目录必须是绝对路径。' ;; esac
case "$BASE_DIR" in /|*/|*/../*|*/..|*/./*|*/.|*//*|*[!A-Za-z0-9_./-]*) fail '安装目录无效。' ;; esac
case "$PORT" in ''|*[!0-9]*) fail '端口无效。' ;; esac
[ "$PORT" -ge 1 ] && [ "$PORT" -le 65535 ] || fail '端口超出范围。'
case "$BIND" in 0.0.0.0|127.0.0.1) ;; *) fail '仅支持 127.0.0.1 或显式 0.0.0.0。' ;; esac

RELEASES_DIR="${BASE_DIR}.releases"
LOCK_DIR="${BASE_DIR}.update-lock"
NEXT_LINK="${BASE_DIR}.next-link"
TMP_DIR=''
LOCK_OWNED=0
NEXT_OWNED=0
NEEDS_ROLLBACK=0
cleanup() {
  if [ "$NEEDS_ROLLBACK" -eq 1 ]; then
    rollback || echo "严重：自动回滚未成功，请保留版本目录人工检查。" >&2
  fi
  [ -z "$TMP_DIR" ] || rm -rf "$TMP_DIR"
  if [ "$LOCK_OWNED" -eq 1 ]; then
    [ "$NEXT_OWNED" -ne 1 ] || rm -f "$NEXT_LINK"
    rmdir "$LOCK_DIR" 2>/dev/null || true
  fi
}
trap cleanup EXIT
trap 'exit 1' INT TERM HUP
umask 022
mkdir -p "$(dirname "$BASE_DIR")"
mkdir "$LOCK_DIR" 2>/dev/null || fail '另一个更新正在运行，或上次更新遗留了锁。'
LOCK_OWNED=1
[ ! -e "$NEXT_LINK" ] && [ ! -L "$NEXT_LINK" ] || fail '遗留切换文件，请先检查。'
[ ! -L "$RELEASES_DIR" ] || fail '版本目录不能是符号链接。'
mkdir -p "$RELEASES_DIR"
TMP_DIR=$(mktemp -d "${RELEASES_DIR}/.download.XXXXXX")

# No arbitrary archive URL or mutable artifact. Resolve the GitHub ref once.
# Integrity is anchored in HTTPS/GitHub and an exact commit, not a detached signature.
if [ -n "${EIANUN_WEB_ARCHIVE_URL:-}" ]; then
  fail '不再支持任意归档 URL；请使用 EIANUN_WEB_RELEASE_COMMIT 指定 gh-pages 的完整提交 SHA。'
fi
COMMIT=${EIANUN_WEB_RELEASE_COMMIT:-}
if [ -z "$COMMIT" ]; then
  wget -qO "$TMP_DIR/ref.json" 'https://api.github.com/repos/illria/eianun-web/git/ref/heads/gh-pages' || fail '无法获取发布版本。'
  COMMIT=$(sed -n 's/^[[:space:]]*"sha"[[:space:]]*:[[:space:]]*"\([a-f0-9]*\)".*/\1/p' "$TMP_DIR/ref.json" | head -n 1)
fi
case "$COMMIT" in ''|*[!a-f0-9]*) fail '发布提交 SHA 无效。' ;; esac
[ "${#COMMIT}" -eq 40 ] || fail '发布提交 SHA 必须是完整的 40 位。'
ARCHIVE="https://github.com/illria/eianun-web/archive/${COMMIT}.tar.gz"
wget -qO "$TMP_DIR/site.tar.gz" "$ARCHIVE" || fail '归档下载失败。'
[ "$(wc -c < "$TMP_DIR/site.tar.gz")" -le 20971520 ] || fail '压缩包超过大小限制。'

# Check filenames and reject links/devices before extraction. The archive is a
# GitHub-generated repository snapshot, with one top-level commit directory.
tar -tzf "$TMP_DIR/site.tar.gz" > "$TMP_DIR/names" || fail '归档无法读取。'
TOP=$(head -n 1 "$TMP_DIR/names" | cut -d/ -f1)
[ "$TOP" = "eianun-web-$COMMIT" ] || fail '归档根目录与指定提交不匹配。'
awk -v top="$TOP" '
  $0 !~ /^[A-Za-z0-9._\/-]+$/ {exit 1}
  index($0,top "/") != 1 {exit 1}
  /(^|\/)\.\.?($|\/)/ || /\/\// {exit 1}
  {if(seen[$0]++)exit 1}
  END {if (NR==0) exit 1}
' "$TMP_DIR/names" || fail '归档包含不安全路径或重复成员。'
tar -tvzf "$TMP_DIR/site.tar.gz" > "$TMP_DIR/types" || fail '归档类型检查失败。'
awk '$0 !~ /^[-d]/ {exit 1}' "$TMP_DIR/types" || fail '归档包含链接或特殊文件。'
tar -xozf "$TMP_DIR/site.tar.gz" -C "$TMP_DIR" || fail '归档解包失败。'
SOURCE_DIR="$TMP_DIR/$TOP"
[ -d "$SOURCE_DIR" ] && [ ! -L "$SOURCE_DIR" ] || fail '解包目录无效。'
[ -s "$SOURCE_DIR/index.html" ] && [ -s "$SOURCE_DIR/RELEASE" ] && [ -s "$SOURCE_DIR/SHA256SUMS" ] || fail '缺少站点入口或校验文件。'
[ -z "$(find "$SOURCE_DIR" ! -type f ! -type d -print -quit)" ] || fail '解包目录存在特殊文件。'
[ "$(du -sk "$SOURCE_DIR" | cut -f1)" -le 22528 ] || fail '解包站点超过大小限制。'
SOURCE_SHA=$(cat "$SOURCE_DIR/RELEASE")
case "$SOURCE_SHA" in ''|*[!a-f0-9]*) fail '源版本无效。' ;; esac
[ "${#SOURCE_SHA}" -eq 40 ] || fail '源版本无效。'
(
  cd "$SOURCE_DIR"
  awk 'length($1)!=64 || $1 !~ /^[a-f0-9]+$/ || NF!=2 || $2 !~ /^\.\/[A-Za-z0-9._\/-]+$/ {exit 1} {p=substr($2,3); if(p ~ /(^|\/)\.\.?($|\/)/ || p ~ /\/\// || p=="SHA256SUMS")exit 1; print $2} END {if(NR==0)exit 1}' SHA256SUMS > "$TMP_DIR/declared" || exit 1
  sort "$TMP_DIR/declared" > "$TMP_DIR/declared.sorted"
  find . -type f ! -path './SHA256SUMS' | sort > "$TMP_DIR/actual"
  cmp "$TMP_DIR/declared.sorted" "$TMP_DIR/actual" || exit 1
  sha256sum -c SHA256SUMS >/dev/null || exit 1
  for route in nifulei-bank nifulei-broker nifulei-crypto nifulei-esim nifulei-roadmap nifulei-journey nifulei-about nifulei-partner; do
    test -s "$route/index.html" || exit 1
  done
) || fail '文件清单、哈希或兼容路由验证失败。'

# Validate everything before touching the active directory. Preserve one prior
# version; migration of a pre-V2 real directory is a one-time non-atomic step.
NEW_DIR="$RELEASES_DIR/release-${COMMIT}"
PREVIOUS=''
if [ -L "$BASE_DIR" ]; then
  PREVIOUS=$(readlink "$BASE_DIR")
  case "$PREVIOUS" in "$RELEASES_DIR"/release-*|"$RELEASES_DIR"/legacy-*) ;; *) fail '当前版本链接指向未知目录。' ;; esac
  PREVIOUS_NAME=${PREVIOUS##*/}
  [ "$PREVIOUS" = "$RELEASES_DIR/$PREVIOUS_NAME" ] || fail '当前版本链接路径无效。'
  [ -d "$PREVIOUS" ] && [ ! -L "$PREVIOUS" ] || fail '现有版本目录无效。'
elif [ -e "$BASE_DIR" ]; then
  [ -d "$BASE_DIR" ] || fail '现有站点不是目录。'
fi
if [ "$PREVIOUS" = "$NEW_DIR" ]; then
  if cmp "$PREVIOUS/SHA256SUMS" "$SOURCE_DIR/SHA256SUMS" >/dev/null 2>&1 && (cd "$PREVIOUS" && sha256sum -c SHA256SUMS >/dev/null 2>&1); then
    echo "EIANUN 已是版本 $SOURCE_SHA，文件校验通过，未修改。"
    exit 0
  fi
  NEW_DIR="$NEW_DIR-repair-$(date +%s)-$$"
fi
# A prior failed update may have left an inactive release: replace only this
# version after complete validation, never delete the current release.
[ ! -L "$NEW_DIR" ] || fail '目标版本目录不能是符号链接。'
[ ! -e "$NEW_DIR" ] || rm -rf "$NEW_DIR"
chmod -R a=rX,u+w "$SOURCE_DIR"
mv "$SOURCE_DIR" "$NEW_DIR"

ACTIVE=0
if command -v rc-service >/dev/null 2>&1 && [ -x /etc/init.d/eianun-web ] && rc-service eianun-web status >/dev/null 2>&1; then ACTIVE=1; fi
switch_link() {
  ln -s "$1" "$NEXT_LINK" || return 1
  NEXT_OWNED=1
  mv -Tf "$NEXT_LINK" "$BASE_DIR" || return 1
  NEXT_OWNED=0
}
rollback() {
  if [ "$NEXT_OWNED" -eq 1 ]; then rm -f "$NEXT_LINK"; NEXT_OWNED=0; fi
  if [ -n "$PREVIOUS" ]; then
    switch_link "$PREVIOUS" || { echo "严重：无法恢复 $PREVIOUS" >&2; return 1; }
  else
    [ ! -L "$BASE_DIR" ] || rm -f "$BASE_DIR"
  fi
  if [ "$ACTIVE" -eq 1 ]; then rc-service eianun-web restart >/dev/null 2>&1 || return 1; fi
  NEEDS_ROLLBACK=0
}
if [ -z "$PREVIOUS" ] && [ -d "$BASE_DIR" ]; then
  PREVIOUS="$RELEASES_DIR/legacy-$(date +%s)-$$"
  mv "$BASE_DIR" "$PREVIOUS" || fail '旧站迁移失败。'
fi
NEEDS_ROLLBACK=1
if ! switch_link "$NEW_DIR"; then fail '站点切换失败，正在回滚。'; fi
if [ "$ACTIVE" -eq 1 ]; then
  if ! rc-service eianun-web restart >/dev/null 2>&1; then fail '服务重启失败，正在回滚。'; fi
  HEALTH=0
  for attempt in 1 2 3 4 5; do
    if wget -qO "$TMP_DIR/health" "http://127.0.0.1:$PORT/RELEASE" && [ "$(cat "$TMP_DIR/health")" = "$SOURCE_SHA" ]; then HEALTH=1; break; fi
    sleep 1
  done
  if [ "$HEALTH" -ne 1 ]; then fail '健康检查失败，正在回滚。'; fi
else
  echo '站点文件已验证并切换；服务未运行，尚未完成 HTTP 健康检查。'
fi
NEEDS_ROLLBACK=0
# Keep active plus previous only; never delete unrelated paths.
for dir in "$RELEASES_DIR"/release-* "$RELEASES_DIR"/legacy-*; do
  [ -d "$dir" ] && [ ! -L "$dir" ] || continue
  [ "$dir" = "$NEW_DIR" ] || [ "$dir" = "$PREVIOUS" ] || rm -rf "$dir"
done
echo "EIANUN 站点版本 $SOURCE_SHA 已更新：$(date -u '+%Y-%m-%d %H:%M:%S UTC')"
