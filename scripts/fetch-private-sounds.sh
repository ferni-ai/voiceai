#!/usr/bin/env bash
# Fetch Ferni's licensed sound clips (whistles, snores, bloopers, gasps, laughs) from the
# private bucket into ./private-sounds, which is gitignored, for the agent image build.
#
# Why: the clips are Pixabay recordings. Their license allows using them in the app but
# not redistributing the files on their own, which a public repo does. The deploy-agent
# chain runs this before `lk agent deploy`; it needs gcloud credentials with read access
# to the bucket. It fails (and stops the chain) if it fetches no clips.
set -euo pipefail
BUCKET="${PRIVATE_SOUNDS_BUCKET:-gs://ferni-private-sounds}"
DEST="$(git rev-parse --show-toplevel)/private-sounds"
mkdir -p "$DEST"
if ! out=$(gcloud storage rsync --recursive --delete-unmatched-destination-objects \
  --exclude='^originals/' "$BUCKET" "$DEST" 2>&1); then
  echo "$out" >&2
  exit 1
fi
n=$(find "$DEST" -name '*.wav' | wc -l | tr -d ' ')
if [ "$n" -eq 0 ]; then
  echo "fetch-private-sounds: no clips in $BUCKET" >&2
  exit 1
fi
echo "private sounds: $n clips"
