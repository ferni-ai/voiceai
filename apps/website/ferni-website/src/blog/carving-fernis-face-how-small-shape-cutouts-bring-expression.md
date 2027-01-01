---
title: "Carving Ferni's Face: How Small Shape Cutouts Bring Expression Back"
excerpt: "We noticed Ferni's expressions felt heavy, so we restored clean cutouts that carve into the head silhouette."
author: "The Ferni Team"
authorInitials: "FE"
authorColor: "#4a6741"
date: 2026-12-21
category: "Building in Public"
image: "carving-fernis-face-how-small-shape-cutouts-bring-expression.png"
imageAlt: "A minimalist line drawing of a hand holding a monstera leaf shaded with green and orange"
readTime: 3
series: "building-in-public"
seriesPart: 11
sources:
  - "PR #4888: fix(web): avatar caps are cutouts again, in the page colour with no rim (https://github.com/ferni-ai/voiceai/pull/4888)"
  - "PR #1176: fix(website): stop presenting invented stories and stats as real in the blog (https://github.com/ferni-ai/voiceai/pull/1176)"
---

When you talk with Ferni on your screen, you won't see eyebrow lines or a mouth. Ferni's head silhouette does all the acting. Top and bottom caps move across the shape to form expressions. Because there are no standard facial features, those small shapes carry a lot of meaning. If their positioning feels off by a bit, the whole face feels wrong.

A little while ago, we noticed that Ferni's face wasn't reading quite right. Seth brought it up in a project thread. He pointed out that the caps felt like they were overlapping the head shape, as if we had placed extra pads on top instead of carving into it. He remembered that they worked better when they were cutouts a couple of months ago.

We went back through earlier work to figure out what had changed. We found two separate updates that had shifted how the face looked. On Oct 23, pull request #2550 made the caps solid white, or ivory on the midnight theme, instead of matching the background color. Then on Oct 29, pull request #3020 added a persona-colour rim around the outside of the head.

That extra rim created an unintended visual effect. When a cap moved to shape an expression, the rim still outlined the circle where space had been cut away. Instead of seeing a carved shape against the page, you saw a line border staying behind. The cap ended up looking like a pad laid over the face.

We realized that when a visual design relies on silhouette, adding extra outlines breaks the feel. Ferni doesn't need outer borders or extra layers. Ferni needs clear, honest shapes that feel natural.

So we fixed this in pull request [#4888](https://github.com/ferni-ai/voiceai/pull/4888).

We restored our Oct 11 rule. The caps now take the background page color in light and dark modes. Because the caps match the background, they carve into the head silhouette again, and the extra rim is gone. We kept a 1px inset on the overlay so the cut edge leaves no thin hairline.

This change put the focus back where it belongs. Ferni's face acts through silhouette again by carving away space rather than stacking shapes on top.

We care about these details because small visual cues shape how it feels to spend time with Ferni. Ferni is new, and essentially no people are using it yet. There are no stories from people or usage numbers to share today. If we ever mention an example person in a post, that's a composite we wrote, not a real person.

We test changes on a development agent first, and those updates reach production later. We're still working through plenty of questions. A reply from Ferni takes around two seconds today, which is slower than we want. We're keeping a close eye on how these basic visual forms feel when you talk with Ferni while we work on response speed.

When building something meant to feel like a warm presence, small details matter. If you want to see how it looks, you can open the app and talk with Ferni today.
