#!/usr/bin/env bash
# Wiki を Docker で起動する。.env が無ければ初期管理者を聞いて作る。
set -euo pipefail
cd "$(dirname "$0")"

if ! command -v docker >/dev/null 2>&1 || ! docker compose version >/dev/null 2>&1; then
  echo "Docker（docker compose）が見つかりません。先にインストールしてください。" >&2
  exit 1
fi

if [ ! -f .env ]; then
  email="${WIKI_ADMIN_EMAIL:-}"
  password="${WIKI_ADMIN_PASSWORD:-}"
  while [[ ! "$email" =~ ^[^[:space:]@]+@[^[:space:]@]+$ ]]; do
    read -rp "初期管理者のメールアドレス: " email
  done
  # .env には単一引用符で書く（$ や # をそのまま扱うため）。そのため ' は使えない
  while [ ${#password} -lt 8 ] || [[ "$password" == *"'"* ]]; do
    read -rsp "初期管理者のパスワード（8 文字以上、' は使えません）: " password
    echo
  done
  EMAIL="$email" PASSWORD="$password" awk '
    /^WIKI_ADMIN_EMAIL=/    { print "WIKI_ADMIN_EMAIL=\x27" ENVIRON["EMAIL"] "\x27"; next }
    /^WIKI_ADMIN_PASSWORD=/ { print "WIKI_ADMIN_PASSWORD=\x27" ENVIRON["PASSWORD"] "\x27"; next }
    { print }
  ' .env.example > .env
  chmod 600 .env
  echo ".env を作成しました。"
else
  echo "既存の .env を使います。"
fi

docker compose up -d --build

port="$(sed -n 's/^WIKI_PORT=//p' .env | tail -n1)"
echo "起動しました: http://localhost:${port:-8473}"
