#!/bin/sh
# Starts the Playwright MCP server for Claude Code (see .mcp.json and CLAUDE.md, "Browser testing").
# Cloud sessions can't download Playwright's browser (the proxy blocks its CDN), and the
# preinstalled Chromium may be an older build than @playwright/mcp expects, so use the newest
# preinstalled Chromium when there is one. Elsewhere, Playwright finds or downloads its own.
set -eu

MCP_VERSION=0.0.86 # bump only after checking it still drives the preinstalled Chromium

browsers="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/.cache/ms-playwright}"
found=""
best=-1
for dir in "$browsers"/chromium-*; do
  rev="${dir##*/chromium-}"
  case "$rev" in '' | *[!0-9]*) continue ;; esac
  for chrome in "$dir"/chrome-linux*/chrome; do
    if [ -x "$chrome" ] && [ "$rev" -gt "$best" ]; then
      best="$rev"
      found="$chrome"
    fi
  done
done

if [ -n "$found" ]; then
  exec npx -y "@playwright/mcp@$MCP_VERSION" --headless --isolated --browser chromium --executable-path "$found"
fi
exec npx -y "@playwright/mcp@$MCP_VERSION" --headless --isolated --browser chromium
