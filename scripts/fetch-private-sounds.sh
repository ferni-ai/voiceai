#!/usr/bin/env bash
# Fetch Ferni's licensed sound clips (whistles, snores, bloopers, gasps, laughs) from the
# private bucket into ./private-sounds, which is gitignored, for the agent image build.
#
# Why: the clips are Pixabay recordings. Their license allows using them in the app but
# not redistributing the files on their own, which a public repo does. The deploy-agent
# chain runs this before `lk agent deploy`; it needs gcloud read access to the bucket.
#
# A missing bucket or credential never blocks a deploy: an urgent fix matters more than a
# whistle. It prints a loud warning and exits 0, and the image ships without the clips
# (whistles and snores fall back to the synthesized sound, bloopers play nothing).
# PRIVATE_SOUNDS_STRICT=1 makes it fail instead. A rollback rebuilds nothing, so it never
# reads the bucket.
set -uo pipefail
BUCKET="${PRIVATE_SOUNDS_BUCKET:-gs://ferni-private-sounds}"
DEST="$(git rev-parse --show-toplevel)/private-sounds"
mkdir -p "$DEST"
out=$(gcloud storage rsync --recursive --delete-unmatched-destination-objects \
  --exclude='^originals/' "$BUCKET" "$DEST" 2>&1)
rc=$?
n=$(find "$DEST" -name '*.wav' | wc -l | tr -d ' ')
if [ "$rc" -ne 0 ] || [ "$n" -eq 0 ]; then
  {
    echo "################################################################"
    echo "# WARNING: could not fetch the private sound clips from $BUCKET (rsync rc=$rc)."
    if [ "$n" -eq 0 ]; then
      echo "# This deploy ships WITHOUT the recorded whistles, snores and bloopers."
    else
      echo "# This deploy ships the $n clips already in private-sounds/, which may be out of date."
    fi
    [ "$rc" -ne 0 ] && echo "$out" | tail -3 | sed 's/^/#   /'
    echo "################################################################"
  } >&2
  [ "${PRIVATE_SOUNDS_STRICT:-0}" = 1 ] && exit 1
  exit 0
fi
echo "private sounds: $n clips"
