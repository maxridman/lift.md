#!/usr/bin/env bash
# Decides which CI jobs a run needs (ADR-073). Prints key=value lines for $GITHUB_OUTPUT:
#   crm      the CRM jobs (lint, types, tests, builds, e2e)
#   auth     the auth e2e job
#   website  the website check
# Usage: detect-changes.sh <event_name> [base_ref]
# Outside a pull request everything runs. If the diff can't be computed, everything runs.
set -uo pipefail

event="${1:?event name}"
base="${2:-}"
dir="$(cd "$(dirname "$0")/.." && pwd)"

run_all() {
  echo "$1" >&2
  echo "crm=true"
  echo "auth=true"
  if [ -d website ]; then echo "website=true"; else echo "website=false"; fi
  exit 0
}

[ "$event" = "pull_request" ] || run_all "Not a pull request: run everything."

patterns() { grep -vE '^[[:space:]]*(#|$)' "$1"; }

if ! changed="$(git diff --name-only "origin/${base}...HEAD")"; then
  run_all "Could not diff against origin/${base}: run everything."
fi

# Files the CRM checks never read: docs, plans, Markdown, the website package.
crm_files="$(printf '%s\n' "$changed" | grep -v -E -f <(patterns "$dir/ci-skip-paths.txt") | grep -v '^$' || true)"
if [ -n "$crm_files" ]; then
  echo "crm=true"
  echo "Files that need the CRM checks:" >&2
  printf '%s\n' "$crm_files" >&2
else
  echo "crm=false"
  echo "Only docs, plans or website files changed: CRM checks skipped." >&2
fi

if [ -n "$crm_files" ] && matched="$(printf '%s\n' "$crm_files" | grep -E -f <(patterns "$dir/auth-e2e-paths.txt"))"; then
  echo "auth=true"
  echo "Auth-related changes:" >&2
  printf '%s\n' "$matched" >&2
else
  echo "auth=false"
  echo "No sign-in, permission or shared layout changes: auth e2e skipped." >&2
fi

if printf '%s\n' "$changed" | grep -q '^website/'; then
  echo "website=true"
else
  echo "website=false"
fi
