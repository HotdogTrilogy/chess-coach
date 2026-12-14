#!/usr/bin/env bash
# Publish: stamp a fresh ?v= on every file reference (so browsers fetch the new code), commit, push.
# Usage: dev/deploy.sh "what changed"
set -euo pipefail
cd "$(dirname "$0")/.."
msg="${1:?commit message}"
new=$(TZ=America/Chicago date +%Y%m%d%H%M%S)
old=$(grep -o 'app\.js?v=[0-9]*' index.html | head -1 | cut -d= -f2)
[ -n "$old" ] && grep -rl "$old" index.html js | xargs sed -i "s/$old/$new/g"
git add -A
git commit -q -m "$msg

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01YR76ULtuDCJuphWj8xRXfH"
git -c push.negotiate=true push -q origin HEAD:main
git log -1 --oneline
