#!/bin/zsh
# Terminates and relaunches the AMAS iOS shell on the dev simulator.
# Pinned to iPhone 17 Pro (iOS 26.4) so it never touches a sibling project's simulator.
set -euo pipefail

UDID="${AMAS_DEV_SIM_UDID:-ADC7BD92-1092-45A9-992E-2D6EF85D1265}"
BUNDLE_ID="org.amas.seminary"

if ! xcrun simctl list devices booted 2>/dev/null | grep -q "$UDID"; then
  exit 0
fi

xcrun simctl launch --terminate-running-process "$UDID" "$BUNDLE_ID" >/dev/null 2>&1 || true
