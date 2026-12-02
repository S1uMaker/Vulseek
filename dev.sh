#!/bin/bash
# Manage the bare-metal dev dependency services (vulseek-postgres / vulseek-redis).
#
# Usage:
#   ./dev.sh up       One command: dependencies + the app in the foreground.
#                     Ctrl+C stops the app; './dev.sh stop' closes dependencies.
#   ./dev.sh start    Dependencies only (scale=1 when the service definition
#                     exists, create it otherwise)
#   ./dev.sh stop     Stop dependencies (scale=0; service definitions and data
#                     volumes are kept)
#   ./dev.sh status   Show current state
#
# Notes:
# - This script only manages dependencies; the app itself always runs on the
#   host — `./dev.sh up` execs it in the foreground, or `pnpm run vulseek:dev`
#   directly. Nothing here ever occupies port 3000 (up aborts if it's taken).
# - This script never runs `docker service rm`; remove services manually if
#   really needed (they require recreation afterwards).
# - Ports 25432/26379 dodge the Windows Hyper-V excluded port ranges on this
#   machine (see AGENTS.md). If a container is healthy but unreachable from
#   the host, check `netsh.exe interface ipv4 show excludedportrange protocol=tcp`
#   and republish on a port outside the excluded ranges.

set -euo pipefail

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

NETWORK="vulseek-network"
PG_SERVICE="vulseek-postgres"
PG_PORT=25432
PG_VOLUME="vulseek-postgres-database"
PG_PASSWORD="amukds4wi9001583845717ad2" # dev-only, same as .env.example
REDIS_SERVICE="vulseek-redis"
REDIS_PORT=26379
REDIS_VOLUME="redis-data-volume"

resolve_app_port() {
	if [ -n "${PORT:-}" ]; then
		echo "$PORT"
		return
	fi
	if [ -f "apps/vulseek/.env" ]; then
		local env_port
		env_port=$(grep -E '^PORT=' apps/vulseek/.env | tail -1 | cut -d= -f2- | tr -d '"'\''[:space:]')
		if [ -n "$env_port" ]; then
			echo "$env_port"
			return
		fi
	fi
	echo "3000"
}
APP_PORT="$(resolve_app_port)"

service_exists() {
	docker service inspect "$1" >/dev/null 2>&1
}

create_postgres() {
	docker service create \
		--name "$PG_SERVICE" \
		--network "$NETWORK" \
		--publish published=$PG_PORT,target=5432,mode=host \
		--env POSTGRES_USER=vulseek \
		--env POSTGRES_PASSWORD="$PG_PASSWORD" \
		--env POSTGRES_DB=vulseek \
		--mount type=volume,source="$PG_VOLUME",target=/var/lib/postgresql/data \
		--health-cmd "pg_isready -U vulseek" \
		--health-interval 10s --health-timeout 5s --health-retries 5 \
		--constraint 'node.role==manager' \
		postgres:16 \
		-c wal_level=replica -c archive_mode=on -c archive_timeout=300 -c wal_keep_size=1GB -c max_wal_senders=10 \
		-c "archive_command=mkdir -p /var/lib/postgresql/data/wal_archive && test ! -f /var/lib/postgresql/data/wal_archive/%f && cp %p /var/lib/postgresql/data/wal_archive/%f" >/dev/null
}

create_redis() {
	docker service create \
		--name "$REDIS_SERVICE" \
		--network "$NETWORK" \
		--publish published=$REDIS_PORT,target=6379,mode=host \
		--mount type=volume,source="$REDIS_VOLUME",target=/data \
		--health-cmd "redis-cli ping" \
		--health-interval 10s --health-timeout 5s --health-retries 5 \
		--constraint 'node.role==manager' \
		redis:7 >/dev/null
}

start_one() {
	local name="$1" create_fn="$2"
	if service_exists "$name"; then
		docker service scale "$name=1" >/dev/null
		echo -e "${GREEN}✅ $name (scale=1)${NC}"
	else
		echo -e "${YELLOW}📦 Creating $name for the first time ...${NC}"
		"$create_fn"
		echo -e "${GREEN}✅ $name created${NC}"
	fi
}

wait_healthy() {
	local name="$1"
	for _ in $(seq 1 30); do
		local cid
		cid=$(docker ps -qf "name=$name" | head -1)
		if [ -n "$cid" ]; then
			local st
			st=$(docker inspect --format '{{.State.Health.Status}}' "$cid" 2>/dev/null || echo "starting")
			if [ "$st" = "healthy" ]; then
				return 0
			fi
		fi
		sleep 2
	done
	return 1
}

port_ok() {
	timeout 1 bash -c "</dev/tcp/127.0.0.1/$1" 2>/dev/null
}

ensure_deps() {
	start_one "$PG_SERVICE" create_postgres
	start_one "$REDIS_SERVICE" create_redis

	for spec in "$PG_SERVICE:$PG_PORT" "$REDIS_SERVICE:$REDIS_PORT"; do
		local name="${spec%%:*}" port="${spec##*:}"
		if wait_healthy "$name"; then
			if port_ok "$port"; then
				echo -e "${GREEN}✅ $name healthy, host port $port reachable${NC}"
			else
				echo -e "${RED}⚠️  $name healthy but host port $port is unreachable${NC}"
				echo -e "${YELLOW}   Hyper-V excluded port ranges may have shifted; see the notes at the top${NC}"
			fi
		else
			echo -e "${RED}⚠️  $name not healthy within 60s; logs: docker service logs $name${NC}"
		fi
	done
}

cmd_start() {
	ensure_deps
	echo ""
	echo -e "${GREEN}🚀 Dependencies ready. Start the app:${NC} ./dev.sh up"
}

cmd_up() {
	ensure_deps
	if port_ok "$APP_PORT"; then
		echo -e "${RED}❌ Port ${APP_PORT} is already in use — a stale dev server?${NC}"
		echo -e "${YELLOW}   Run: pkill -f \"server/server.ts\"  then retry ./dev.sh up${NC}"
		exit 1
	fi
	echo ""
	echo -e "${GREEN}🚀 Starting the app (Ctrl+C stops it; './dev.sh stop' afterwards closes dependencies)${NC}"
	echo -e "${GREEN}🌐 Local:   http://localhost:${APP_PORT}${NC}"
	local wsl_ip
	wsl_ip=$(hostname -I 2>/dev/null | awk '{print $1}')
	if [ -n "$wsl_ip" ]; then
		echo -e "${GREEN}🌐 Network: http://${wsl_ip}:${APP_PORT}${NC}"
	fi
	# exec replaces this script with tsx: no intermediate shell survives, and
	# the whole chain stays in the terminal's foreground process group — so a
	# single Ctrl+C reaps tsx AND the node child (no orphaned port).
	cd apps/vulseek
	exec node_modules/.bin/tsx -r dotenv/config ./server/server.ts --project tsconfig.server.json
}

cmd_stop() {
	for name in "$PG_SERVICE" "$REDIS_SERVICE"; do
		if service_exists "$name"; then
			docker service scale "$name=0" >/dev/null
			echo -e "${GREEN}⏹️  $name (scale=0)${NC}"
		else
			echo -e "${YELLOW}⚠️  $name does not exist, skipping${NC}"
		fi
	done
	echo -e "${GREEN}✅ Dependencies stopped (service definitions and volumes kept; 'start' restores them)${NC}"
}

cmd_status() {
	echo "--- swarm services ---"
	docker service ls 2>/dev/null | grep -E "vulseek-(postgres|redis)" || echo "(postgres/redis services not created)"
	echo "--- containers ---"
	docker ps -a --format '{{.Names}}\t{{.Status}}' | grep -E "vulseek-(postgres|redis)" | sed 's/\.[0-9]*\.[a-z0-9]*\t/\t/' || echo "(no related containers)"
	echo "--- host ports ---"
	for spec in "postgres:$PG_PORT" "redis:$REDIS_PORT"; do
		local label="${spec%%:*}" port="${spec##*:}"
		if port_ok "$port"; then
			echo "$label :$port reachable"
		else
			echo "$label :$port unreachable"
		fi
	done
	echo "--- dev server ---"
	if pgrep -f "server/server.ts" >/dev/null 2>&1; then
		echo "running (http://localhost:${APP_PORT})"
	else
		echo "not running (cd ~/fuzz/Vulseek && ./dev.sh up)"
	fi
}

case "${1:-}" in
	up) cmd_up ;;
	start) cmd_start ;;
	stop) cmd_stop ;;
	status) cmd_status ;;
	*)
		echo "Usage: $0 {up|start|stop|status}"
		exit 1
		;;
esac
