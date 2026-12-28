#!/usr/bin/env bash
set -euo pipefail

compose() {
  docker compose -p "$project" -f "$(dirname "$0")/compose.gates.yml" "$@"
}

project="catraca-gates-$$-$RANDOM"
trap 'compose down -v --remove-orphans --rmi local >/dev/null 2>&1' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

compose build gates
compose run --rm -T gates </dev/null
