#!/usr/bin/env bash
# Runs the built Kineflare app in the background, so it survives your terminal closing.
#
#   deploy/start.sh         real generations (TREG_TOKEN in .env.local, with its daily budget)
#   deploy/start.sh mock    free sample files instead of real generations
#
# Build first: npm ci && npm run build
#
# Everything this script keeps lives in deploy/run/ (ignored by git):
#   data/          the database and the files people make
#   server.log     the log
#   env            optional extra settings, one NAME=value per line
#   origin.txt     optional: the public https address, if the app sits behind a link or proxy
#   engine/        optional: run Supercomputer on a Hermes agent (see docs/hermes-on-orgo.md)
#     hermes-api.key   the agent's API key
#     engine.token     the token the agent uses to call Kineflare's tools
#     name.txt         the name members see (default: Hermes)
#     url.txt          where the agent's API is (default: this machine's end of tunnel.sh)
#     off              an empty file with this name turns the engine off
#
# PORT (default 3000) and BIND can be set when calling the script. BIND defaults to 127.0.0.1,
# so only this machine can reach the app. A proxy, tunnel or link on this machine still can.
# BIND=0.0.0.0 opens it to the whole local network; do that only when something on another
# machine has to reach this port directly.
set -euo pipefail

DEPLOY_DIR="$(cd "$(dirname "$0")" && pwd)"
APP_DIR="$(cd "$DEPLOY_DIR/.." && pwd)"
RUN_DIR="$DEPLOY_DIR/run"
PORT="${PORT:-3000}"
BIND="${BIND:-127.0.0.1}"

if [ ! -d "$APP_DIR/.next" ]; then echo "not built yet: run npm ci && npm run build"; exit 1; fi
mkdir -p "$RUN_DIR"
"$DEPLOY_DIR/stop.sh" > /dev/null 2>&1 || true

# Whatever answers on the port now is not ours, and would be taken for it below.
case "$BIND" in 0.0.0.0|::|'[::]') host=127.0.0.1 ;; *:*) host="[$BIND]" ;; *) host="$BIND" ;; esac
if curl -s -o /dev/null -m 2 "http://$host:$PORT/"; then
  echo "not started: another server already answers on http://$host:$PORT. Stop it, or set PORT to a free one."
  exit 1
fi

# A clean environment: the only keys the server can see are the ones in .env.local and the
# files named below. SUPER_MODE stays mock unless deploy/run/env says otherwise, so
# Supercomputer cannot start cloud computers or connect outside apps by accident.
vars=(
  "PATH=$PATH" "HOME=$HOME" "NODE_ENV=production"
  "KINEFLARE_DATA_DIR=$RUN_DIR/data"
  "SUPER_MODE=mock"
)
if [ -s "$RUN_DIR/origin.txt" ]; then
  origin="$(tr -d ' \n\r' < "$RUN_DIR/origin.txt")"
  vars+=("KINEFLARE_ORIGIN=$origin")
  case "$origin" in https://*) vars+=("COOKIE_SECURE=1") ;; esac
fi
if [ "${1:-}" = "mock" ]; then vars+=("TREG_MODE=mock"); fi

ENGINE_DIR="$RUN_DIR/engine"
engine="built-in"
if [ -s "$ENGINE_DIR/hermes-api.key" ] && [ -s "$ENGINE_DIR/engine.token" ] && [ ! -e "$ENGINE_DIR/off" ]; then
  url="http://127.0.0.1:18642"
  if [ -s "$ENGINE_DIR/url.txt" ]; then url="$(tr -d ' \n\r' < "$ENGINE_DIR/url.txt")"; fi
  name="Hermes"
  if [ -s "$ENGINE_DIR/name.txt" ]; then name="$(head -n 1 "$ENGINE_DIR/name.txt")"; fi
  vars+=(
    "SUPER_ENGINE=hermes" "HERMES_URL=$url" "SUPER_ENGINE_NAME=$name"
    "HERMES_API_KEY_FILE=$ENGINE_DIR/hermes-api.key"
    "SUPER_ENGINE_TOKEN_FILE=$ENGINE_DIR/engine.token"
  )
  engine="$name (Hermes)"
fi

# Extra settings last, so they can override the defaults above.
if [ -s "$RUN_DIR/env" ]; then
  while IFS= read -r line; do
    case "$line" in ''|'#'*) continue ;; *=*) vars+=("$line") ;; esac
  done < "$RUN_DIR/env"
fi

cd "$APP_DIR"
. "$DEPLOY_DIR/detach.sh"
detach nohup env -i "${vars[@]}" node node_modules/next/dist/bin/next start -H "$BIND" -p "$PORT" \
  >> "$RUN_DIR/server.log" 2>&1 < /dev/null &
pid=$!
echo "$pid" > "$RUN_DIR/server.pid"

# Say "started" only once the server answers and its database opens, so a failed start is never
# reported as running.
for _ in $(seq 1 120); do
  if ! kill -0 "$pid" 2> /dev/null; then
    rm -f "$RUN_DIR/server.pid"
    echo "the server stopped while starting. The end of $RUN_DIR/server.log:"
    tail -n 20 "$RUN_DIR/server.log"
    exit 1
  fi
  code="$(curl -s -o /dev/null -m 2 -w '%{http_code}' "http://$host:$PORT/api/health" || true)"
  if [ "$code" = 200 ]; then
    echo "started, pid $pid, http://$host:$PORT, mode ${1:-live}, chat engine: $engine"
    exit 0
  elif [ "$code" != 000 ]; then
    echo "pid $pid is running but answers with an error ($code). deploy/stop.sh ends it. The end of $RUN_DIR/server.log:"
    tail -n 20 "$RUN_DIR/server.log"
    exit 1
  fi
  sleep 0.5
done
echo "pid $pid is running but did not answer on http://$host:$PORT within 60 seconds. See $RUN_DIR/server.log"
exit 1
