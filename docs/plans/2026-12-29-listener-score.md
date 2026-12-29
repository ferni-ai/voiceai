# A local listener for "does he sound human" (2026-12-29)

Issue: #6585.

## Why

The audio judge (`scripts/voice-eval/audio-judge.mjs`) asks a general audio LLM how human Ferni sounds. Published results show zero-shot audio LLMs are close to chance at telling a human recording from good TTS saying the same words (SDiaReward, ACL 2026, arXiv 2603.14889). The `voiceHuman` score has not moved across changes people can hear. A model trained for exactly this distinction, run locally, could measure it at no cloud cost.

## What ships, in order

1. **Scorer harness (this PR):** `listener-windows.mjs` cuts a recorded voice-eval call into short windows (up to 8 alternating turns, each a 16 kHz clip of at most 30 s, ending on a Ferni turn). `listener-score.mjs` hands them to any scorer command and writes `<run>.listener.json` beside the run.
   - It is never merged into the judge verdict or the nightly bar.
   - It refuses any run whose `meta.uid` is not a voice-eval test account, before reading audio.
   - It names and downloads no model.
2. **A scorer:** one of the two below, after Seth decides.
3. **Checks before anyone trusts it:** both use consented audio of real two-person calls, which does not exist yet.
   - *Same words:* a person's real turns beat the same words re-voiced with Ferni's Cartesia voice in at least 90% of 50 or more pairs. This shows the model transfers to Sonic and to call audio. It was trained on neither.
   - *People agree:* on about 30 blind pairs of Ferni clips (two builds, same scenario), each rated by three people for which sounds more like a person, the model agrees at least 70% of the time, and more often than the audio judge does.
4. **Into the bar:** only after both checks pass, as its own row beside `voiceHuman`.

## Which model

| Option | Licence | Status |
|---|---|---|
| SDiaReward-3B | weights Apache-2.0, but its base Qwen2.5-Omni-3B is under the Qwen Research License (non-commercial) | Not usable |
| SDiaReward-7B | weights tagged Apache-2.0 "for research use", base Qwen2.5-Omni-7B Apache-2.0, trained on a research-only dataset | Waiting on Seth: ask the authors first, or skip it |
| Our own pairwise model | SDiaReward's training code (Apache-2.0) on an Apache or MIT base (Qwen2.5-Omni-7B, Qwen2-Audio-7B-Instruct), trained on Sonic re-voicings of consented human audio | Fallback |

The SDiaReward dataset is gated to non-commercial academic use and is not used.

## Limits

- Scores only rank things against each other. They are comparable only for the same scorer, scenario and caller voice.
- The scripted caller is also TTS, and a window holds caller turns too. Compare only Ferni builds against each other, with the caller held fixed.
- The model runs on the Mac Studio (PyTorch on MPS, about 18 GB in bf16 for a 7B), not on Google Cloud.
