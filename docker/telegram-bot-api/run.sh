#!/bin/sh
# Starts the Bot API server and the file endpoint; if either stops, the
# container stops (the platform restarts it). Downloaded media older than a day
# is deleted: the worker copies each file into storage within minutes.
set -eu
DIR=/var/lib/telegram-bot-api
# Started as root only to own the mounted volume (platform volumes are root-owned);
# both servers then run as the unprivileged botapi user.
if [ "$(id -u)" = "0" ]; then
  chown -R botapi:botapi "$DIR" /tmp/telegram-bot-api /etc/nginx/conf.d
  exec su-exec botapi:botapi "$0" "$@"
fi
: "${TELEGRAM_API_ID:?TELEGRAM_API_ID is required}"
: "${TELEGRAM_API_HASH:?TELEGRAM_API_HASH is required}"
: "${TELEGRAM_BOT_TOKEN:?TELEGRAM_BOT_TOKEN is required (for the file endpoint)}"

# The nginx image's entrypoint renders /etc/nginx/templates into conf.d.
/docker-entrypoint.sh nginx -e stderr -t >/dev/null

telegram-bot-api --local \
  --api-id="$TELEGRAM_API_ID" --api-hash="$TELEGRAM_API_HASH" \
  --http-ip-address=:: --http-port=8081 \
  --dir="$DIR" --temp-dir=/tmp/telegram-bot-api &
BOT=$!
nginx -e stderr -g "daemon off;" &
WEB=$!

while kill -0 "$BOT" 2>/dev/null && kill -0 "$WEB" 2>/dev/null; do
  find "$DIR" -type f -mmin +1440 \
    \( -path '*/photos/*' -o -path '*/videos/*' -o -path '*/voice/*' -o -path '*/music/*' \
       -o -path '*/documents/*' -o -path '*/video_notes/*' -o -path '*/animations/*' \) \
    -delete 2>/dev/null || true
  sleep 60
done
kill "$BOT" "$WEB" 2>/dev/null || true
exit 1
