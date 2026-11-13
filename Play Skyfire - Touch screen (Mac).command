#!/bin/bash
# Starts Skyfire in the touch-screen layout, in its own Chrome window when Chrome is installed (else the default browser).
exec "$(dirname "$0")/Play Skyfire (Mac).command" --touch "$@"
