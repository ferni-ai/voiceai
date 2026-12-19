---
title: "Listening for the Warmth in Ferni's Voice"
excerpt: "We've been working on a way to listen to how Ferni sounds out loud, focusing on warmth, timing, and natural reactions."
author: "The Ferni Team"
authorInitials: "FE"
authorColor: "#4a6741"
date: 2026-12-07
category: "Product"
image: "listening-for-the-warmth-in-fernis-voice.png"
imageAlt: "A brown line drawing of a coffee cup with swirling tan steam on a cream background"
readTime: 3
sources:
  - "PR #4515: feat(voice-eval): a blind audio judge for how ferni sounds (https://github.com/ferni-ai/voiceai/pull/4515)"
  - "brand/FERNI-CAPABILITIES.md [what we are aiming for, not what has shipped]"
  - "PR #1176: fix(website): stop presenting invented stories and stats as real in the blog (https://github.com/ferni-ai/voiceai/pull/1176)"
---

When you pick up the phone to talk with someone you care about, the words you share are only half the story. The rest lives in the sound of the voice itself. A quick laugh, a gentle mm-hm of agreement, or a warm pause over the line changes how close you feel. We want Ferni to bring a bit of human magic into the quiet gaps of your day, like a thoughtful friend on the phone. But reading written text on a screen doesn't show us how speech actually sounds out loud. Written transcripts leave out tone, rhythm, and timing.

Research shows that hearing a voice changes how thoughtful and human a speaker feels to someone listening. Words that look fine on paper can feel flat or abrupt when spoken. That is why we've been working on better ways to listen to our work. Before this effort, our nightly evaluation code only read text transcripts. Nothing about how Ferni sounded could move our evaluation score. To change that, we've been building a blind listener that scores recorded test calls directly, which we worked on in [#4515](https://github.com/ferni-ai/voiceai/pull/4515).

Because privacy matters, it's important to be clear about how this testing happens. Ferni is new, and changes run on a development agent first before reaching production. We don't record calls when people talk to Ferni. This audio evaluation works strictly on test calls recorded on our development agent.

To judge a test call fairly, the listener needs to hear both sides without getting confused. We built a stereo mixing step that puts the person calling on the left channel and the agent on the right channel. Keeping the speakers on separate channels helps the system hear each voice clearly, along with pauses and reactions between them.

Once the stereo track is ready, the system rates what it hears across four distinct areas: how human the voice sounds, the timing of replies, the natural prosody of speech, and small vocal reactions like laughs or mm-hms. Each area gets scored on a scale from 1 to 5. The anchor for these numbers comes down to simple human connection. A score of 3 means the voice sounds like a good friend on the phone, while a score of 5 means it sounds better than any friend.

During the evaluation, if out-of-range values or junk data appear, the system drops them so the scores stay clean. It then merges the voice scores into the main report alongside transcript scores. It also saves the evidence and notes the worst audio moment, so we can listen to where things fell short and fix them.

Paying attention to timing is especially important right now. Today, getting a reply from Ferni takes around two seconds. That is slower than we want, and two seconds of silence during a phone call can feel noticeable. By evaluating test recordings instead of reading text, we can hear exactly where those pauses happen and how they shape the conversation.

We've been building these evaluation tools behind the scenes because we care about how Ferni sounds when you talk together. Paying attention to warmth, timing, and tone helps us build something gentle for the gaps in your day. If you want to try out a conversation for yourself, you can call Ferni and see how the voice feels.
