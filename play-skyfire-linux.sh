#!/bin/sh
# Starts the Skyfire local server and opens the game in the browser.
cd "$(dirname "$0")/game" || exit 1
if command -v python3 >/dev/null 2>&1; then exec python3 serve.py "$@"; fi
if command -v node >/dev/null 2>&1; then exec node serve.mjs "$@"; fi
echo "Could not start a local server: install Python 3 (or Node.js) and run this file again."
