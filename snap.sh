#!/usr/bin/env bash
# snap.sh — Screenshot → file + clipboard in one shot
# Usage: bind this to a hotkey (e.g. Super+Shift+S)
#
# What it does:
#   1. Opens area selection (or falls back to full screen)
#   2. Saves to ~/Screenshots/<timestamp>.png
#   3. Copies the image to clipboard (for Ctrl+V into Claude.ai)
#   4. Copies the file path to selection clipboard (for pasting into terminal/CC)
#   5. Shows a notification with the path
#
# Dependencies (install one):
#   Best:    sudo apt install flameshot    (or brew install flameshot)
#   Alt:     sudo apt install maim xclip xdotool
#   macOS:   built-in screencapture (no install needed)

set -euo pipefail

DIR="${SCREENSHOT_DIR:-$HOME/Screenshots}"
mkdir -p "$DIR"
FILENAME="$(date +%Y%m%d-%H%M%S).png"
FILEPATH="$DIR/$FILENAME"

notify() {
  if command -v notify-send &>/dev/null; then
    notify-send -t 2000 "Screenshot saved" "$1"
  elif [[ "$OSTYPE" == darwin* ]]; then
    osascript -e "display notification \"$1\" with title \"Screenshot saved\""
  fi
}

copy_image() {
  if [[ "$OSTYPE" == darwin* ]]; then
    osascript -e "set the clipboard to (read (POSIX file \"$1\") as «class PNGf»)"
  elif command -v xclip &>/dev/null; then
    xclip -selection clipboard -t image/png -i "$1"
  elif command -v wl-copy &>/dev/null; then
    wl-copy < "$1"
  fi
}

# ── Try screenshot tools in order of preference ──

if command -v flameshot &>/dev/null; then
  # Flameshot: area select with annotation tools, saves + copies
  flameshot gui --path "$DIR" --raw > "$FILEPATH" 2>/dev/null || true
  if [[ -s "$FILEPATH" ]]; then
    copy_image "$FILEPATH"
  else
    rm -f "$FILEPATH"
    echo "Cancelled."
    exit 0
  fi

elif [[ "$OSTYPE" == darwin* ]]; then
  # macOS: native area select
  screencapture -i "$FILEPATH"
  if [[ -f "$FILEPATH" ]]; then
    copy_image "$FILEPATH"
  else
    echo "Cancelled."
    exit 0
  fi

elif command -v maim &>/dev/null; then
  # maim: lightweight area select
  maim -s "$FILEPATH" 2>/dev/null || { echo "Cancelled."; exit 0; }
  copy_image "$FILEPATH"

elif command -v gnome-screenshot &>/dev/null; then
  gnome-screenshot -a -f "$FILEPATH" 2>/dev/null || { echo "Cancelled."; exit 0; }
  copy_image "$FILEPATH"

elif command -v scrot &>/dev/null; then
  scrot -s "$FILEPATH" 2>/dev/null || { echo "Cancelled."; exit 0; }
  copy_image "$FILEPATH"

else
  echo "No screenshot tool found. Install one of: flameshot, maim, scrot"
  echo "  Ubuntu/Debian: sudo apt install flameshot"
  echo "  macOS: built-in (no install needed)"
  exit 1
fi

# Print path for easy use in Claude Code
echo "$FILEPATH"

# Also copy path to primary selection (middle-click paste in terminals)
if command -v xclip &>/dev/null; then
  echo -n "$FILEPATH" | xclip -selection primary
fi

notify "$FILEPATH"
