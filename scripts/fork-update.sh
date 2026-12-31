#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

BUILD_DESKTOP=false
INSTALL_APP=false
APP_DEST="/Applications/T3 Code (Fork).app"

usage() {
  cat <<'EOF'
Usage: bash scripts/fork-update.sh [options]

Pulls the latest Ana-Naasan/t3code main branch and syncs workspace dependencies.

Options:
  --desktop        Also package a fresh macOS .dmg into release/
  --install        Package the macOS .dmg and install/update "/Applications/T3 Code (Fork).app"
  --replace-beta   With --install, replace "/Applications/T3 Code (Beta).app" instead
  -h, --help       Show this help message

Examples:
  pnpm fork:update                     # Pull main + sync deps (for pnpm dev / pnpm dev:desktop)
  pnpm fork:update:desktop             # Pull main + sync deps + build macOS .dmg
  bash scripts/fork-update.sh --install
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --desktop)
      BUILD_DESKTOP=true
      shift
      ;;
    --install)
      BUILD_DESKTOP=true
      INSTALL_APP=true
      shift
      ;;
    --replace-beta)
      APP_DEST="/Applications/T3 Code (Beta).app"
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

if [[ -n "$(git status --porcelain)" ]]; then
  echo "Working tree has uncommitted changes. Commit or stash them before running fork:update." >&2
  exit 1
fi

CURRENT_BRANCH="$(git rev-parse --abbrev-ref HEAD)"
if [[ "$CURRENT_BRANCH" != "main" ]]; then
  echo "Switching from '$CURRENT_BRANCH' to 'main'..."
  git switch main
fi

BEFORE_SHA="$(git rev-parse HEAD)"
echo "Fetching origin/main..."
git fetch origin main
git pull --ff-only origin main
AFTER_SHA="$(git rev-parse HEAD)"

if [[ "$BEFORE_SHA" == "$AFTER_SHA" ]]; then
  echo "Already up to date at $(git rev-parse --short HEAD)."
else
  echo "Updated main:"
  git log --oneline "${BEFORE_SHA}..${AFTER_SHA}"
fi

if ! command -v pnpm >/dev/null 2>&1; then
  echo "pnpm was not found on PATH. Install the pnpm version listed in package.json (packageManager)." >&2
  exit 1
fi

echo "Syncing dependencies..."
pnpm install --frozen-lockfile

if [[ "$BUILD_DESKTOP" == true ]]; then
  if [[ "$(uname -s)" != "Darwin" ]]; then
    echo "--desktop packaging is currently configured for macOS. Run 'pnpm dev' or 'pnpm dev:desktop' on this OS." >&2
    exit 1
  fi

  ARCH="$(uname -m)"
  if [[ "$ARCH" == "arm64" ]]; then
    BUILD_ARCH="arm64"
  else
    BUILD_ARCH="x64"
  fi

  CLEAN_TMPDIR="$(mktemp -d /tmp/t3-fork-build.XXXXXX)"
  trap 'rm -rf "$CLEAN_TMPDIR"' EXIT

  echo "Packaging macOS (${BUILD_ARCH}) desktop DMG..."
  TMPDIR="$CLEAN_TMPDIR" node scripts/build-desktop-artifact.ts --platform mac --target dmg --arch "$BUILD_ARCH"

  VERSION="$(node -p 'require("./apps/desktop/package.json").version')"
  DMG_PATH="$REPO_ROOT/release/T3-Code-${VERSION}-${BUILD_ARCH}.dmg"
  echo "Built DMG: $DMG_PATH"

  if [[ "$INSTALL_APP" == true ]]; then
    if [[ ! -f "$DMG_PATH" ]]; then
      echo "Expected DMG not found at $DMG_PATH" >&2
      exit 1
    fi
    MOUNT_DIR="$(mktemp -d /tmp/t3-fork-dmg.XXXXXX)"
    STAGE=""
    MOUNTED=false
    cleanup_install() {
      if [[ -n "$STAGE" ]]; then
        if [[ -d "$STAGE/previous.app" && ! -e "$APP_DEST" ]]; then
          mv "$STAGE/previous.app" "$APP_DEST" || echo "Restore from $STAGE/previous.app" >&2
        fi
        if [[ ! -e "$STAGE/previous.app" ]]; then rm -rf "$STAGE"; fi
      fi
      if [[ "$MOUNTED" == true ]]; then hdiutil detach "$MOUNT_DIR" -quiet || true; fi
      rmdir "$MOUNT_DIR" || true
      rm -rf "$CLEAN_TMPDIR"
    }
    trap cleanup_install EXIT
    hdiutil attach "$DMG_PATH" -nobrowse -quiet -mountpoint "$MOUNT_DIR"
    MOUNTED=true
    SOURCE_APP="$(find "$MOUNT_DIR" -maxdepth 1 -name '*.app' | head -n 1)"
    if [[ -z "$SOURCE_APP" ]]; then
      echo "No .app bundle found inside $DMG_PATH" >&2
      exit 1
    fi
    echo "Installing to $APP_DEST..."
    STAGE="$(mktemp -d "${APP_DEST}.install.XXXXXX")"
    ditto "$SOURCE_APP" "$STAGE/next.app"
    diff -qr "$SOURCE_APP" "$STAGE/next.app"
    if [[ -e "$APP_DEST" ]]; then mv "$APP_DEST" "$STAGE/previous.app"; fi
    mv "$STAGE/next.app" "$APP_DEST"
    rm -rf "$STAGE/previous.app"
    echo "Installed $APP_DEST"
  fi
else
  echo ""
  echo "Ready. Start the fork with:"
  echo "  pnpm dev:desktop   # Electron desktop dev app"
  echo "  pnpm dev           # Web dev app"
  echo "Or build a standalone macOS DMG with:"
  echo "  pnpm fork:update:desktop"
fi
