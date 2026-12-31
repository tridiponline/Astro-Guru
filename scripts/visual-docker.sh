#!/usr/bin/env bash
# Runs the visual regression tests inside the pinned Playwright container, the
# same image CI uses (.github/workflows/ci.yml, job "visual"), so screenshots do
# not depend on the fonts or graphics stack of the machine running them.
#
#   scripts/visual-docker.sh                       # compare with the baselines
#   scripts/visual-docker.sh --update-snapshots    # rewrite the baselines after an intended change
#
# Extra arguments go to `playwright test`. Needs Docker. The working tree
# (tracked and untracked, not ignored files) is copied into the container and
# dependencies are installed there, so host node_modules are never touched.
# Updated baselines are copied back to tests/e2e/__screenshots__; on failure the
# diffs land in test-results/visual-docker/.
set -euo pipefail

IMAGE="mcr.microsoft.com/playwright:v1.63.0-noble"
ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"
mkdir -p test-results/visual-docker

docker_args=(--rm -i --ipc=host --network host -e CI=1 -e HOME=/root
  -v "$ROOT/tests/e2e/__screenshots__:/out/screenshots"
  -v "$ROOT/test-results/visual-docker:/out/results")
# Pass a corporate or sandbox proxy (and its CA bundle) through to npm, if one is set.
for var in HTTPS_PROXY HTTP_PROXY NO_PROXY https_proxy http_proxy no_proxy; do
  if [ -n "${!var:-}" ]; then docker_args+=(-e "$var"); fi
done
if [ -n "${NODE_EXTRA_CA_CERTS:-}" ] && [ -f "$NODE_EXTRA_CA_CERTS" ]; then
  docker_args+=(-v "$NODE_EXTRA_CA_CERTS:/tmp/extra-ca.crt:ro" -e NODE_EXTRA_CA_CERTS=/tmp/extra-ca.crt)
fi

git ls-files -z --cached --others --exclude-standard \
  | tar --null --ignore-failed-read -T - -cf - 2>/dev/null \
  | docker run "${docker_args[@]}" "$IMAGE" bash -euo pipefail -c '
      mkdir -p /work && cd /work && tar -xf -
      npm ci --no-audit --no-fund
      status=0
      npx playwright test -c tests/e2e/playwright.config.ts visual "$@" || status=$?
      for arg in "$@"; do
        if [ "$arg" = "--update-snapshots" ] || [ "$arg" = "-u" ]; then cp -a tests/e2e/__screenshots__/. /out/screenshots/; fi
      done
      if [ "$status" -ne 0 ] && [ -d test-results ]; then cp -a test-results/. /out/results/; fi
      exit "$status"
    ' bash "$@"
