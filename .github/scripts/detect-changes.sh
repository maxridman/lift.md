#!/usr/bin/env bash
# Decides which CI jobs a run needs (ADR-073). Prints key=value lines for $GITHUB_OUTPUT:
#   crm      the CRM jobs (lint, types, tests, builds, e2e)
#   auth     the auth e2e job
#   guides   which part of "On-screen guides" runs: all, assistant or none
#   website  the website check
# Usage: detect-changes.sh <event_name> [base_ref]
# Outside a pull request everything runs but the guides, which have a nightly run of their own
# (.github/workflows/guides.yml). If a pull request's diff can't be computed, everything runs.
set -uo pipefail

event="${1:?event name}"
base="${2:-}"
dir="$(cd "$(dirname "$0")/.." && pwd)"

# run_all <reason> <guides>
run_all() {
  echo "$1" >&2
  echo "crm=true"
  echo "auth=true"
  echo "guides=$2"
  if [ -d website ]; then echo "website=true"; else echo "website=false"; fi
  exit 0
}

[ "$event" = "pull_request" ] || run_all "Not a pull request: run everything but the guides." none

patterns() { grep -vE '^[[:space:]]*(#|!|$)' "$1"; }
# The "!" lines of a list, without the "!".
exceptions() { sed -n 's/^!//p' "$1"; }

if ! changed="$(git diff --name-only "origin/${base}...HEAD")"; then
  run_all "Could not diff against origin/${base}: run everything." all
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

# Succeeds when a CRM file matches a job's own path list.
matches() {
  local job="$1" list="$dir/$2" matched
  matched="$(printf '%s\n' "$crm_files" | grep -E -f <(patterns "$list"))"
  if [ -n "$matched" ] && [ -n "$(exceptions "$list")" ]; then
    matched="$(printf '%s\n' "$matched" | grep -v -E -f <(exceptions "$list"))"
  fi
  if [ -z "$matched" ]; then
    echo "No changes that need $job: skipped." >&2
    return 1
  fi
  echo "Changes that need $job:" >&2
  printf '%s\n' "$matched" >&2
}

if matches "auth e2e" auth-e2e-paths.txt; then echo "auth=true"; else echo "auth=false"; fi
if matches "the on-screen guides" guides-e2e-paths.txt; then
  echo "guides=all"
elif matches "the assistant's check" assistant-e2e-paths.txt; then
  echo "guides=assistant"
else
  echo "guides=none"
fi

if printf '%s\n' "$changed" | grep -q '^website/'; then
  echo "website=true"
else
  echo "website=false"
fi
