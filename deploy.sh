#!/usr/bin/env bash
set -euo pipefail

# =============================================================================
# deploy.sh - Slackbot deployment script
#
# Usage: ./deploy.sh <commit-sha>
#
# This script is executed on the Ubuntu server via SSH from GitHub Actions.
# It performs a full deployment including:
#   - Database backup
#   - Docker Compose rebuild and restart
#   - Database migration
#   - Health checks
#   - Slack notifications
# =============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LOCK_FILE="${SCRIPT_DIR}/.deploy.lock"
DEPLOYED_SHA_FILE="${SCRIPT_DIR}/.deployed-sha"
LOG_FILE="${SCRIPT_DIR}/.deploy.log"

# Load environment variables
if [[ -f "${SCRIPT_DIR}/.env" ]]; then
  set -a
  source "${SCRIPT_DIR}/.env"
  set +a
fi

# =============================================================================
# Logging functions
# =============================================================================

log() {
  local msg="[$(date -u '+%Y-%m-%dT%H:%M:%SZ')] $*"
  echo "$msg" | tee -a "$LOG_FILE"
}

log_error() {
  local msg="[$(date -u '+%Y-%m-%dT%H:%M:%SZ')] ERROR: $*"
  echo "$msg" | tee -a "$LOG_FILE" >&2
}

# =============================================================================
# Slack notification function
# =============================================================================

send_slack_notification() {
  local message="$1"
  local channel="${NOTIFY_CHANNEL_ID:-}"

  # Skip if no channel configured
  if [[ -z "$channel" ]]; then
    log "NOTIFY_CHANNEL_ID not set, skipping Slack notification"
    return 0
  fi

  # Skip if no bot token
  if [[ -z "${SLACK_BOT_TOKEN:-}" ]]; then
    log "SLACK_BOT_TOKEN not set, skipping Slack notification"
    return 0
  fi

  # Send notification via Slack Web API
  local response
  response=$(curl -s -X POST https://slack.com/api/chat.postMessage \
    -H "Authorization: Bearer ${SLACK_BOT_TOKEN}" \
    -H "Content-Type: application/json; charset=utf-8" \
    -d "{\"channel\": \"${channel}\", \"text\": \"${message}\"}" 2>&1) || true

  # Check response
  if echo "$response" | grep -q '"ok":true'; then
    log "Slack notification sent: $message"
  else
    log_error "Failed to send Slack notification: $response"
  fi
}

# =============================================================================
# Lock management
# =============================================================================

acquire_lock() {
  exec 200>"$LOCK_FILE"
  if ! flock -n 200; then
    log_error "Another deployment is in progress (lock file: $LOCK_FILE)"
    exit 1
  fi
  log "Lock acquired"
}

release_lock() {
  flock -u 200
  log "Lock released"
}

# =============================================================================
# Validation
# =============================================================================

validate_sha() {
  local sha="$1"

  if [[ -z "$sha" ]]; then
    log_error "Usage: $0 <commit-sha>"
    exit 1
  fi

  # Validate SHA format (40 hex characters)
  if ! [[ "$sha" =~ ^[a-f0-9]{40}$ ]]; then
    log_error "Invalid SHA format: $sha (expected 40 hex characters)"
    exit 1
  fi

  log "Validating SHA: $sha"
}

validate_git_repo() {
  if ! git -C "$SCRIPT_DIR" rev-parse --git-dir >/dev/null 2>&1; then
    log_error "Not a git repository: $SCRIPT_DIR"
    exit 1
  fi

  # Check if SHA exists in the repository
  if ! git -C "$SCRIPT_DIR" cat-file -e "$1" 2>/dev/null; then
    log_error "SHA not found in repository: $1"
    log_error "Run 'git fetch origin' first or verify the SHA"
    exit 1
  fi

  log "SHA validated: $1"
}

# =============================================================================
# Health check
# =============================================================================

health_check() {
  log "Running health checks..."

  # Check if containers are running
  local bot_status admin_status
  bot_status=$(docker compose -f "${SCRIPT_DIR}/compose.yaml" ps --format json bot 2>/dev/null | jq -r '.[0].State // "not found"' 2>/dev/null || echo "unknown")
  admin_status=$(docker compose -f "${SCRIPT_DIR}/compose.yaml" ps --format json admin 2>/dev/null | jq -r '.[0].State // "not found"' 2>/dev/null || echo "unknown")

  log "Container status - bot: $bot_status, admin: $admin_status"

  # Check admin HTTP endpoint (via docker exec since no host port binding)
  local max_retries=10
  local retry=0
  local admin_healthy=false

  while [[ $retry -lt $max_retries ]]; do
    if docker compose -f "${SCRIPT_DIR}/compose.yaml" exec -T admin wget -q --spider http://127.0.0.1:3000/ 2>/dev/null; then
      admin_healthy=true
      break
    fi
    log "Admin health check retry $((retry + 1))/$max_retries..."
    sleep 2
    retry=$((retry + 1))
  done

  if [[ "$admin_healthy" != "true" ]]; then
    log_error "Admin health check failed after $max_retries retries"
    return 1
  fi

  log "Health checks passed"
  return 0
}

# =============================================================================
# Main deployment
# =============================================================================

main() {
  local target_sha="$1"
  local previous_sha=""

  # Read previous deployed SHA
  if [[ -f "$DEPLOYED_SHA_FILE" ]]; then
    previous_sha=$(cat "$DEPLOYED_SHA_FILE")
    log "Previous deployed SHA: $previous_sha"
  else
    log "No previous deployment record found"
  fi

  log "=========================================="
  log "Deployment started"
  log "Target SHA: $target_sha"
  log "Previous SHA: ${previous_sha:-none}"
  log "=========================================="

  # Acquire lock
  acquire_lock

  # Validate SHA format
  validate_sha "$target_sha"

  # Fetch latest from origin (must happen before SHA validation)
  log "Fetching from origin..."
  git -C "$SCRIPT_DIR" fetch origin 2>&1 | tee -a "$LOG_FILE"

  # Validate SHA exists in repository (after fetch)
  validate_git_repo "$target_sha"

  # Send deployment start notification
  send_slack_notification ":wrench: サーバがシャットダウンします（デプロイ開始）\nTarget SHA: \`${target_sha:0:7}\`"

  # Checkout target SHA
  log "Checking out $target_sha..."
  git -C "$SCRIPT_DIR" checkout "$target_sha" 2>&1 | tee -a "$LOG_FILE"

  # Database backup (using disposable container)
  log "Creating database backup..."
  mkdir -p "${SCRIPT_DIR}/backups"
  docker compose -f "${SCRIPT_DIR}/compose.yaml" run --rm \
    -e DB_PATH=/data/slackbot.sqlite \
    -e BACKUP_DIR=/backups \
    -v "${SCRIPT_DIR}/backups:/backups" \
    bot pnpm --filter @slackbot/db db:backup 2>&1 | tee -a "$LOG_FILE"

  # Stop all services (including cloudflared)
  log "Stopping all services..."
  docker compose -f "${SCRIPT_DIR}/compose.yaml" down 2>&1 | tee -a "$LOG_FILE"

  # Build all services
  log "Building Docker images..."
  docker compose -f "${SCRIPT_DIR}/compose.yaml" build 2>&1 | tee -a "$LOG_FILE"

  # Start all services
  log "Starting all services..."
  docker compose -f "${SCRIPT_DIR}/compose.yaml" up -d 2>&1 | tee -a "$LOG_FILE"

  # Run database migration
  log "Running database migration..."
  docker compose -f "${SCRIPT_DIR}/compose.yaml" run --rm \
    bot pnpm --filter @slackbot/db db:migrate 2>&1 | tee -a "$LOG_FILE"

  # Health check
  if ! health_check; then
    log_error "Health check failed"
    send_slack_notification ":x: デプロイが失敗しました（ヘルスチェック失敗）\nTarget SHA: \`${target_sha:0:7}\`\nPrevious SHA: \`${previous_sha:0:7}\`\nロールバックを検討してください。"
    release_lock
    exit 1
  fi

  # Record deployed SHA
  echo "$target_sha" > "$DEPLOYED_SHA_FILE"
  log "Deployed SHA recorded: $target_sha"

  # Send deployment completion notification
  send_slack_notification ":white_check_mark: サーバが起動しました（Socket Mode接続済み）\nTarget SHA: \`${target_sha:0:7}\`"

  log "=========================================="
  log "Deployment completed successfully"
  log "=========================================="

  # Release lock
  release_lock
}

# =============================================================================
# Entry point
# =============================================================================

main "$@"