# Voice sensing P0, second run: overlapped speech set aside first

Offline eval, public datasets only. The first run
([2026-11-voice-sensing-p0.md](2026-11-voice-sensing-p0.md)) failed on "unsure", mostly
because of windows where a second voice is as loud as the person. This run adds an
overlap detector that sets such windows aside before the speaker is judged. It changes no
runtime code.

## Protocol (fixed before any result)

Corpora, rooms, trials, models, window lengths, latency limit and score-threshold recipe
are the first run's, unchanged. Added:

- **Detector:** pyannote segmentation 3.0 (MIT), as the ONNX export
  `sherpa-onnx-pyannote-segmentation-3-0`, pinned by sha256. It hears the whole window
  before the voiced-frame gate. A window's overlap share is the share of its frames where
  the top class is a pair of voices.
- **Set aside:** a window whose overlap share is above `t_ov`. `t_ov` is the DEV value that
  sets aside at most 5% of the windows with one voice (clean, far, child). TEST is never
  used to choose it.
- **Score thresholds** come from the DEV windows that are left.
- **First candidate:** WeSpeaker at 4 s, as the first run's verdict says. The other
  combinations are reported beside it.

Two results are reported:

1. **The P0 rule, unchanged.** A window set aside is an unsure trial. This is the only one
   that can be a PASS.
2. **Judged windows only.** The same four numbers over the windows left, with the share set
   aside per condition. This is not a pass. It says how good the decision is when Ferni
   makes one.

**What to expect from (1).** Setting windows aside cannot pass it. In four of the five pooled
conditions a second voice talks through the whole window, so a perfect detector sets 80% of
trials aside, and the rule allows 30% unsure. A PASS under the unchanged rule needs the
voices separated, not skipped. On a real call people overlap for a small part of the time,
which this mix does not model. Whether (2) is enough for a shadow-mode trial is the owner's
decision, and the rule stays as it is until the owner changes it.

## Results

All numbers come from `2026-12-voice-sensing-p0-overlap.results.generated.json`.

**The P0 rule: FAIL, for both models at both window lengths.** As expected, only (c) fails.

| Model     | Window | (a) false other | (b) false owner | (b) child | (c) unsure  | (d) latency | Verdict  |
| --------- | ------ | --------------- | --------------- | --------- | ----------- | ----------- | -------- |
| WeSpeaker | 4 s    | 0.13%           | 0.28%           | 0.10%     | 75.95% FAIL | pass        | **FAIL** |
| WeSpeaker | 2 s    | 0.13%           | 0.35%           | 0.13%     | 81.05% FAIL | pass        | **FAIL** |
| ECAPA     | 4 s    | 0.13%           | 0.24%           | 0.14%     | 84.09% FAIL | pass        | **FAIL** |
| ECAPA     | 2 s    | 0.75%           | 0.30%           | 0.25%     | 77.19% FAIL | pass        | **FAIL** |

**Judged windows only (not a pass):**

| Model     | Window | False other | False owner | False owner, child | Unsure | Unsure (owner) |
| --------- | ------ | ----------- | ----------- | ------------------ | ------ | -------------- |
| WeSpeaker | 4 s    | 0.37%       | 0.84%       | 0.10%              | 28.06% | 4.30%          |
| WeSpeaker | 2 s    | 0.32%       | 0.90%       | 0.13%              | 51.94% | 13.31%         |
| ECAPA     | 4 s    | 0.37%       | 0.72%       | 0.14%              | 52.41% | 3.74%          |
| ECAPA     | 2 s    | 1.90%       | 0.76%       | 0.25%              | 42.16% | 15.21%         |

**What the detector set aside on TEST.** It is the same for both models. `t_ov` came out as 0:
over 95% of DEV one-voice windows have no frame with two voices, so one such frame is enough.

| Condition                        | Set aside, 4 s | Set aside, 2 s |
| -------------------------------- | -------------- | -------------- |
| One voice, close (clean)         | 0.31%          | 0.31%          |
| One voice, far                   | 9.69%          | 13.13%         |
| One child's voice                | 0.24%          | 0.00%          |
| TV, 5 dB quieter than the person | 72.19%         | 60.31%         |
| Second adult, 5 dB quieter       | 73.75%         | 65.31%         |
| TV, as loud as the person        | 86.25%         | 83.75%         |
| Second adult, as loud            | 90.94%         | 80.31%         |

### What this says

- **When Ferni does judge**, WeSpeaker at 4 s is rarely wrong. It took the owner for someone else
  in 0.37% of the owner's judged windows and someone else for the owner in 0.84% of theirs. The
  first figure is 2 windows of 535, from 40 speakers: resampling the speakers gives 0 to 0.93%.
  The owner is left unsure in 4.30%; nearly all of the 28.06% unsure is strangers. ECAPA, the live
  model, leaves over 40% of judged windows unsure.
- **With one voice only**, the first run already has WeSpeaker at 4 s by condition: the owner was
  never taken for someone else in 320 close and 320 far windows, and someone else was taken for
  the owner in 1.35% (close) and 1.16% (far). Unsure was 38.34% and 38.73% of all trials, but 0% and
  0.94% of the owner's.
- **When two people talk over each other**, there is usually no answer: 72-91% of those 4 s
  windows are set aside.
- **The detector is not perfect.** At 4 s it misses 9-14% of the windows with an equally loud second
  voice and 26-28% of those with a quieter one, and it sets aside 10% of far one-voice windows. So
  46% of the judged windows still have two voices.
- **The few equally loud ones it misses in DEV cost the most.** They pull the "other" threshold
  down. With those windows left out of DEV by label, the same TEST windows give 6.81% unsure
  instead of 28.06% (checked after the run, by the reviewer; not a result of the protocol). This
  suggests that a better detector would help more than a better speaker model.
- The detector was built for 10 s of audio and hears 2 s or 4 s here. Whether more context would
  help it was not tested.
- It is cheap: p95 17 ms for 4 s of audio on one core of a busy Apple Silicon Mac.

### What it does not say

- Nothing here was measured on a real call. The rooms are simulated, the speech is read aloud,
  and the overlap lasts the whole window. The limits in the first run's "Rule critique" apply.
- The judged-only numbers were always going to be reported, but no pass mark was set for them.
  WeSpeaker at 4 s lands inside the P0 limits there, but only just on unsure (28.06%, or 26 to 30%
  when the speakers are resampled). That is an observation, not a pass.

### Next

P1 is still not built from this result. The options are to separate overlapped voices
(target-speaker extraction) and run P0 again, or for the owner to accept "no answer while
people overlap" and check the one-voice numbers on real calls in shadow mode, where nothing the
model says changes the call.

## How to rerun

As in the first run, then add `--overlap`:

```sh
./fetch.sh /path/to/data
.venv/bin/python owner_vs_other.py --data /path/to/data --cache /path/to/cache \
  --out results.json --overlap /path/to/data/overlap.onnx
```

Without `--overlap` the script grades the first run's rule only. This run gave the first run's
pooled numbers again (WeSpeaker at 4 s: 39.88% unsure), so the two are comparable.
