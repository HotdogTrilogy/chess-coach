#!/usr/bin/env bash
# Publish: pull the latest, stamp a fresh ?v= on every file reference (so browsers fetch the new code), commit, push.
# The roadmap is NOT kept in this repo (the repo is public): it lives in the claude.ai project and a private notes repo.
# Usage: dev/deploy.sh "what changed"
set -euo pipefail
cd "$(dirname "$0")/.."
msg="${1:?commit message}"
# another chat may have pushed meanwhile: bring its changes in first (keeps ours on top)
git fetch -q --depth 50 origin main
git rebase -q --autostash origin/main
new=$(TZ=America/Chicago date +%Y%m%d%H%M%S)
old=$(grep -o 'app\.js?v=[0-9]*' index.html | head -1 | cut -d= -f2)
[ -n "$old" ] && grep -rl "$old" index.html js | xargs sed -i "s/$old/$new/g"
git add -A
# the roadmap is private (it lives in the private notes repo and the claude.ai project): never publish it here
if git ls-files | grep -qi '^roadmap'; then echo "Refusing to publish: a roadmap file is in the public repo. Remove it first." >&2; exit 1; fi
git commit -q -m "$msg

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01YR76ULtuDCJuphWj8xRXfH"
git -c push.negotiate=true push -q origin HEAD:main
git log -1 --oneline
