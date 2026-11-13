#!/bin/bash
# Starts the Skyfire local server and opens the game in the browser (Chrome when installed).
# Uses Python 3, then Node.js, then the Ruby that ships with macOS; nothing needs to be installed on most Macs.
cd "$(dirname "$0")/game" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

PY="$(command -v python3)"
# /usr/bin/python3 is only a stub until the Command Line Tools are installed; do not trigger the install dialog
if [ -n "$PY" ] && { [ "$PY" != /usr/bin/python3 ] || xcode-select -p >/dev/null 2>&1; }; then
  exec "$PY" serve.py "$@"
fi
if command -v node >/dev/null 2>&1; then
  exec node serve.mjs "$@"
fi
if command -v ruby >/dev/null 2>&1 && ruby -e 'require "webrick"' >/dev/null 2>&1; then
  PORT=8187
  echo "Skyfire is running at http://127.0.0.1:$PORT/"
  echo "Keep this window open while you play. Close it (or press Ctrl+C) to stop."
  case " $* " in *" --no-open "*) ;; *)
    ( sleep 1.5
      if [ -d "/Applications/Google Chrome.app" ]; then open -a "Google Chrome" "http://127.0.0.1:$PORT/"
      else open "http://127.0.0.1:$PORT/"; fi ) & ;;
  esac
  exec ruby -e 'require "webrick"
    m = WEBrick::HTTPUtils::DefaultMimeTypes.merge("js" => "text/javascript", "mjs" => "text/javascript", "glb" => "model/gltf-binary", "json" => "application/json")
    s = WEBrick::HTTPServer.new(BindAddress: "127.0.0.1", Port: 8187, DocumentRoot: Dir.pwd, MimeTypes: m, AccessLog: [], Logger: WEBrick::Log.new(nil, 0))
    trap("INT") { s.shutdown }
    s.start'
fi
echo "Could not start a local server: this Mac has no Python 3, Node.js or Ruby."
echo "Install the Command Line Tools (run: xcode-select --install) and open this file again."
read -r -p "Press Enter to close."
