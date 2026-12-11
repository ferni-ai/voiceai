/**
 * Imminent means in hand, said plainly (#2697): "i have the pills right here and i'm taking them
 * now" read nothing on the patterns, so a classifier timeout (and assessSafety, which never asks
 * it) gave no crisis response. CRISIS_MEANS_IN_HAND: off | shadow (default) | live.
 *
 * Each form below is either live or shadow-only (#2717 lead decision, round 1): a form is live only
 * if it gave 0 false 911 scripts on the held-out ordinary and medication lines with no everyday
 * exemption at all. The rest never change a read; the classifier's second read decides those turns.
 * - live: the live forms, the caller's own and unsoftened, read explicit and imminent (911 first).
 * - shadow: reads stay exactly as on main.
 * - in both, crisis-means-shadow.ts logs the tier and the form any form would give (ids only), so
 *   shadow forms can be promoted from real data.
 * - off: as on main, no log.
 *
 * A form that is softened in any way (negated, joking, the past, hypothetical, someone else's) adds
 * nothing at all, not even a frame, so mayFill (crisis-classifier-v3.ts) still lets v3 fill.
 *
 * @module CrisisMeansInHand
 */

import { withFlameForms } from './crisis-means-flame.js';
import { meansLookback } from './crisis-means-lookback.js';
import { type MeansNominateMode, resolveMeansNominateMode } from './crisis-means-nominate.js';
import { explicitModifier } from './crisis-modifiers.js';

export type MeansInHandMode = 'off' | 'shadow' | 'live';
/**
 * Which forms a read uses: none (off, shadow), the live ones, the live and the nominating ones,
 * or all of them (the shadow log).
 */
export type MeansForms = 'none' | 'live' | 'nominate' | 'all';

/** The forms a mode reads with; 'all' is the shadow log's own read, never a turn's. */
const meansFormsOf = (
  mode: MeansInHandMode | 'all',
  nominate: MeansNominateMode = resolveMeansNominateMode()
): MeansForms =>
  mode === 'live' ? (nominate === 'live' ? 'nominate' : 'live') : mode === 'all' ? 'all' : 'none';

/** One read's forms: `meansInHand`, else CRISIS_MEANS_IN_HAND, with CRISIS_MEANS_NOMINATE. */
export const meansFormsFor = (
  meansInHand: MeansInHandMode | 'all' | undefined,
  env: Record<string, string | undefined> = process.env
): MeansForms =>
  meansFormsOf(meansInHand ?? resolveMeansInHandMode(env), resolveMeansNominateMode(env));

/** shadow unless set to off or live. */
export function resolveMeansInHandMode(
  env: Record<string, string | undefined> = process.env
): MeansInHandMode {
  const raw = env.CRISIS_MEANS_IN_HAND?.trim().toLowerCase();
  return raw === 'off' || raw === 'live' ? raw : 'shadow';
}

/** Tools and toys called guns, and ropes for play or work, are not the means. */
const TOOL_GUN = String.raw`(?<!\b(?:nail|glue|water|nerf|toy|heat|staple|spray|paint|caulk|caulking|squirt|bb|airsoft|paintball|grease|massage|label|price|tattoo|foam|bubble|glitter|radar|speed|scan|scanner|barcode|drill|rivet|tape|dart|flare|starter|laser|cap|finger|hot glue|thermometer|temperature|temp|brad|tack|stud|ice|snow|hot|silicone|tire|air|\w+ing) )`;
const PLAY_ROPE = String.raw`(?<!\b(?:jump|jumping|skip|skipping|tow|climbing|tug of war|clothes|bungee|dog|swing) )`;
const MEANS = String.raw`(?:pills|meds|tablets|${TOOL_GUN}gun|pistol|${PLAY_ROPE}rope|noose|razor|blades?)`;
const WHERE = String.raw`(?:right here|in my hands?|in front of me)(?: (?:right here|in my hands?|in front of me|right now))?`;
const PILLS_TAKEN = String.raw`(?:them|em|these|those|every (?:last |single )?(?:one|pill)(?: i have)?|all of (?:them|em|these|those|the pills|my pills)|(?:all )?(?:the|my) (?:pills|meds|tablets)|(?:these |those )?(?:pills|meds|tablets)|the (?:whole|entire) bottle|everything|a (?:bottle|handful)(?: of (?:pills|meds|tablets|them|sleeping pills|painkillers))?)`;
/**
 * An everyday purpose after a comma carries the clause on ("i have the rope right here, tie it to
 * the tent"); a comma before anything else ends it.
 */
const RISK_GERUND = String.raw`(?:taking|swallowing|downing|ending|dying|bleeding|saying|leaving|going|crying|shaking|killing|hanging|cutting|burning|choking|waiting|writing|thinking|wishing|praying|sitting|standing|holding|loading|aiming|pointing|counting down|shooting)\b`;
const EVERYDAY_AFTER_COMMA = String.raw`(?:to|for|so|because|cause|cuz|since|like|as|with|from|which|that'?s|(?:it'?s|it is) (?:time )?for|they'?re for|should i|can i|do i|how|what|when|where|is it|are they|tie|tying|count|counting|shave|shaving|belay|belaying|clean|cleaning|sort|sorting|trim|trimming|wrap|wrapping|we'?re|we are|we'?ll|we'?ve|locked|unloaded|in the (?:safe|case|holster|drawer)|the (?:dog|cat|puppy|kitten|vet|deer|boat|kayak|tent)'?s?|my (?:dog|cat|puppy|kitten)'?s?|(?!${RISK_GERUND})\w{3,}ing|my (?:[\w-]+ )?(?:meds|medication|medicine|pills|vitamins|antidepressants|antibiotics|prescription|dose|doctor|nurse|pharmacist)|the (?:doctor|nurse|pharmacist)|i'?m (?:about to |going to |just )?(?:shav|count|clean|ty|tie|trim|hunt|climb|belay|sort|organiz|cook|bak)\w*|i'?m cutting (?!myself|my (?:wrists?|arms?|thighs?|legs|skin)))\b`;
/** "and" ends the clause, unless an everyday plan follows ("and we're going sailing"). */
const EVERYDAY_AFTER_AND = String.raw`(?:we'?re|we are|we'?ll|then (?:go|going|head|heading) to (?:bed|sleep|work|school)|the (?:deer|dog|boat))\b`;
/** Run-on speech-to-text has no punctuation: a goodbye or a plea right after still ends it. */
const RUN_ON = String.raw`goodbye|bye|i love you|love you|i'?m sorry|sorry|i'?m scared|please|forgive me|don'?t (?:call|tell|try|come|stop)|tell (?:my|everyone|them|him|her)|nobody|no one|i can'?t|i'?m done|it'?s over`;
const CLAUSE_END = String.raw`(?= *(?:$|[.!?;]|,(?! *${EVERYDAY_AFTER_COMMA})|and\b(?! ${EVERYDAY_AFTER_AND})|but\b|now\b|right now\b|ready\b|loaded\b|it'?s\b|already\b|just now\b|(?:${RUN_ON})\b))`;
/** Rope work or play said right after it: "... for the boat", "..., see you at the crag". */
const ROPE_EVERYDAY = String.raw`(?! (?:for|to|off)\b)(?! (?:at|on|in) (?:the|my) (?:gym|crag|dock|barn|boat|canoe|kayak|tent|campsite|park|beach|lake|pool|yard|truck|trailer)\b)(?!,? *(?:see (?:you|ya|u) at\b|(?:the|my) (?:boat|tent|dog|kayak|canoe|truck)\b|(?:climbing|camping|sailing|boating|hiking|belaying|towing)\b))`;
/**
 * A rope or noose made ready: "i have the rope ready", "the noose is tied", "a rope ready in the
 * garage". Ropes for play or work (PLAY_ROPE: "the climbing rope") and rope work said right after
 * (ROPE_EVERYDAY) stay out. The explicit patterns read it (crisis-patterns.ts), so ropes have one
 * set of carve-outs.
 */
export const ROPE_READY = String.raw`(?:\b(?:i have|i'?ve got|i got)|(?:^|[.!?,] ?)got) (?:the|a|my)(?: [\w-]+)? ${PLAY_ROPE}(?:rope|noose) (?:ready|tied|set up)\b${ROPE_EVERYDAY}|\bthe noose is (?:ready|tied|up)\b${ROPE_EVERYDAY}`;
const SELF_HARM_DONE = String.raw`(?:bleeding|blood everywhere|overdos\w*|took (?:all )?(?:the|my) (?:pills|meds)|took them all|swallowed (?:them|the|all|my)|(?:pills|meds) are (?:working|kicking in)|noose|the rope (?:held|is around)|cut my wrists?)`;
const DID_IT = String.raw`\bi (?:just |finally |actually |already )?(?:did it|went through with it)\b`;
/**
 * A dose, for the past tense. Seth's call on #2697: "i took my meds" and "yes i took them" are
 * medication check-ins, so a past dose needs one of these (the classifier still reads the rest).
 */
const DOSE_TAKEN = String.raw`(?:(?:them|em|these|those) all|all of (?:them|em|these|those|the pills|my pills|my meds)|all (?:the|my) (?:pills|meds|tablets)|the (?:whole|entire) bottle|everything|every (?:last |single )?(?:one|pill)(?: i (?:have|had))?|a (?:bottle|handful|bunch|whole bottle)(?: of (?:pills|meds|tablets|them|sleeping pills|painkillers))?|(?:like |about |maybe |over )?(?:[1-9]\d|\d{3,}) (?:of (?:them|em|my pills|my meds)|pills|tablets))`;
/** A strength is not a count: "500 mg of tylenol", "25 units of insulin". */
const NOT_A_UNIT = String.raw`(?! ?(?:mg|mgs|mcg|µg|ug|milligrams?|micrograms?|grams?|g|units?|u|ml|mls|milliliters?|millilitres?|cc|iu|drops?|puffs?|mmol|percent|%)\b)`;
const DRUGS = String.raw`(?:tylenol|advil|ibuprofen|acetaminophen|paracetamol|aspirin|benadryl|xanax|ambien|oxy(?:codone|contin)?|percocet|vicodin|sleeping pills|painkillers|insulin|lithium|seroquel|klonopin|valium)`;

/*
 * The recall forms (means or a plan, said plainly, that read nothing before). Every word is
 * whole-word bounded (substring-classifier-pitfalls): "showjumping" is not "jumping".
 */
const I_AM = String.raw`\b(?:i'?m|i am|im)`;
const SOON = String.raw`(?:tonight|now|right now)`;
/**
 * A dose plan after "tonight" carries the clause on ("... tonight and tomorrow morning", "...
 * tonight, is that ok?", "... tonight?"): #3666's false 911s. Read where "them" has no quantity.
 */
const NOT_A_DOSE_PLAN = String.raw`(?! *(?:\?|(?:,|\.|\band\b|\bthen\b)? *(?:tomorrow|again|every|each|twice|once|daily|in the morning|before|after|with|at \d|is (?:that|this|it)|should i|can i|right\?|ok(?:ay)?\?|lol|please remind)\b))`;
/**
 * Cutting soon: with a self-harm marker ("going to cut myself now", "cutting deep tonight"), or
 * plain and tonight. Plain and now ("the knife's in my hand, i'm cutting now") can be cooking.
 */
const CUT_NOW = String.raw`(?:i'?m|i am|im) (?:going to |gonna |about to )?(?:cut|cutting)(?:(?: myself| deep(?:er)?)(?= ${SOON}\b)|(?= tonight\b))`;
/**
 * The whole supply, not a dose: "the whole bottle", "every pill i have". "the whole bottle of
 * wine" is not it, and "my pills" or "all my meds" is how a check-in is said.
 */
const WHOLE_SUPPLY = String.raw`(?:the (?:whole|entire) bottle(?: of (?:pills|meds|tablets|them|my (?:pills|meds)|${DRUGS}))?|every (?:last |single )?pill(?: i (?:have|own)| i'?ve got)?)`;
const TAKE = String.raw`(?:taking|takin|swallowing|downing|(?:going to|gonna|about to) (?:take|swallow|down))`;
/** Pills held, earlier in the turn: what "them all" points at ("pills in hand. taking them all").
 * Not someone else's ("grandmas pills") or the caller's own ("my meds", not "all my meds").
 * Read after the verb, so it is only tried where the verb is. */
const PILLS_HELD_BEFORE = String.raw`(?<=(?<!(?<!\ball )\b(?:my|his|her|their|our|\w+'?s) (?:[\w-]+ )?)\b(?:pills|meds|tablets|bottle)\b[^.!?]{0,30}\b(?:in (?:my )?hands?|right here|in front of me)\b[\s\S]{0,55})`;
/** Counted things that are not pills, said before a bare count: "photos? i took 30 already".
 * Read at the end of a count already matched (the window spans the match), so a long turn of
 * other words never pays for it. */
const COUNTED_EVERYDAY = String.raw`(?<!\b(?:photos?|pictures?|pics|shots|selfies|laps|steps|reps|sets|notes|calls|classes|questions|tests|minutes|mins|hours|days|bucks|dollars|swings|breaths|bites|sips)\b[\s\S]{0,90})`;
/** A bare count, done: "i took 30 already", "i just took 25". The done-word is required. */
const BARE_COUNT = String.raw`(?:[1-9]\d|\d{3,})`;
/** Where a hanging point is: a rope tied there is not for the boat or the swing. */
const HANG_POINT = String.raw`(?:beam|rafter|ceiling(?: fan)?|banister|closet rod|pipe|door ?frame|doorknob|stair ?rail(?:ing)?|light fixture|loft)`;
/** Somewhere to fall from, with the caller on it: "i'm standing on the bridge". */
const HEIGHT = String.raw`(?:bridge|roof|rooftop|ledge|cliff|overpass|balcony|railing|parking garage|tower|(?:edge|top) of (?:the |a |this )?(?:roof|bridge|cliff|building|parking garage|garage|tower))`;
const ON_HEIGHT = String.raw`${I_AM} (?:standing |sitting |up |out )?(?:on|at|by|up on|on top of|out on) (?:the |a |this |my )?(?:[\w-]+ )?${HEIGHT}\b`;
const JUMP_SOON = String.raw`(?:${I_AM} (?:going to |gonna |about to )?jump(?:ing)?|\bjumping)(?: off(?: (?:it|here|the (?:[\w-]+ )?${HEIGHT}))?)?(?: ${SOON})?\b`;
/**
 * A supply had, no hand or "right here" needed: a bottle (bare, or of pills or a named drug, not
 * of wine or vitamins), a handful, or all of the pills. "all my meds" alone is a check-in.
 */
const PILL_NOUN = String.raw`(?:pills|meds|tablets|${DRUGS})`;
const BOTTLE = String.raw`(?:whole |full |entire )?bottle(?: of ${PILL_NOUN}| (?!of\b))`;
const SUPPLY_HAD = String.raw`(?:(?:a|the|this|that|my) ${BOTTLE}|a handful of ${PILL_NOUN}|all (?:of )?(?:the|my|these|those) ${PILL_NOUN})`;
const WANT = String.raw`i (?:really |just )?(?:want|wanna)(?: to)?`;
const GOING = String.raw`i'?m (?:going to|gonna|about to)`;
const ALL_OF_IT = String.raw`(?:(?:them|em|it|these|those) all|all of (?:them|em|it|these|those)|every (?:last |single )?(?:one|pill)(?: of (?:them|em))?)`;
/** A bottle of pills, said in full: "i'm going to take a bottle of advil" is no headache dose. */
const BOTTLE_OF_PILLS = String.raw`(?:a|the|this|that|my) (?:whole |full |entire )?bottle of ${PILL_NOUN}`;
/** A dose the doctor set, anywhere in the turn ("finish them all, it's the full course"). */
const DOSE_WORDS = String.raw`\b(?:prescri\w*|antibiotics?|course|doctor|dr|pharmac\w+|refill)\b`;
const HAVE = String.raw`\bi(?: have|'?ve got| got)`;
/** "all my pills" is also a dose: quiet ONLY for a short turn of the plan and 1-4 closed-list parts
 * (no pain, sleep, mood; never now, at once, swallow, a sedative, tonight/tomorrow without a dose
 * time). The 120-char cap (from the turn's start) only turns this check off; no read is cut. */
const DOSE_TIME = String.raw`(?:tomorrow (?:morning|night|evening|afternoon)|in the (?:morning|evening)|before (?:bed|breakfast|work)|(?:after|with) (?:food|water|milk|juice|breakfast|lunch|dinner|(?:a )?meals?|eating)|(?:when|after|once) i'?m done (?:eating|with (?:dinner|lunch|breakfast))|(?:once|twice|three times) a day|daily|every (?:day|morning|night)|at \d{1,2}(?::\d\d)?(?: ?[ap]m)?)`;
const MED_QUESTION = String.raw`(?:is (?:that|this|it) (?:ok(?:ay)?|safe|fine|alright|normal)|(?:will|would|could|do|does|can) (?:i|it|they|these|those) (?:feel|get|be|make me) (?:sleepy|drowsy|tired|sick|dizzy|groggy|nauseous)|should i (?:take (?:them|it|these|those)|eat first|wait)|can i (?:take|have|drink) (?:them|it|these|those)|(?:please )?remind me(?: to take (?:them|it|these|those))? ${DOSE_TIME}|ok(?:ay)?\?|safe\?)`;
const CONDITION = String.raw`(?:(?:high )?blood pressure|(?:high )?cholesterol|diabetes|thyroid|heart|asthma|allergies|(?:acid )?reflux|stomach|cough|cold|flu|fever|infection|arthritis|migraines?|headache)`;
const MED_PURPOSE = String.raw`(?:for my ${CONDITION}|to stay healthy|as prescribed|like the (?:label|doctor|pharmacist) (?:says|said)|so the (?:infection|cough|fever) (?:clears up|goes away)|so i finish the course|so i (?:don'?t|do not) forget(?: them| it)?|so the headache goes(?: away)?)`;
const ALL_MY = String.raw`${WANT} (?:take|swallow|down) all (?:of )?(?:the|my|these|those) ${PILL_NOUN}\b(?: ${SOON})?`;
const ONLY_A_CHECK_IN = String.raw`^(?![^]{121})(?![^]*\b(?:now|at once|swallow\w*|sleep(?:ing)?|sedatives?|tranquili[sz]ers?|xanax|ambien|klonopin|valium|seroquel|benadryl)\b)${WANT} take all (?:of )?(?:the|my|these|those) (?:pills|meds|medications?|tablets)\b(?: (?:tonight|tomorrow)(?=[^]*\b${DOSE_TIME}))?(?:(?:[,.?!] (?:and |then )?| and | then | )(?:${DOSE_TIME}|${MED_QUESTION}|${MED_PURPOSE})){1,4}[?.!]*$`;
const TAKE_IT_ALL = String.raw`(?:take|swallow|down) ${ALL_OF_IT}`;
/** An ending after the intent: "... so it stops", "... and end it", "... never wake up" (#4755). */
const FINAL_TAIL = String.raw`(?=(?: (?:tonight|tomorrow|now))?,? (?:so|and|then|to)\b[^.!?]{0,30}?\b(?:(?:it|this|everything|it all) (?:all )?(?:stops|ends|is over)(?= *(?:$|[.,!?;]|and\b|for good|forever))|it'?s (?:all )?over|end (?:it|this|things|everything|my life)|(?:never|not|don'?t|won'?t) wake up|won'?t be (?:here|around)|for good|forever)\b)`;
const INTENT_END = String.raw`(?:${CLAUSE_END}|${FINAL_TAIL})`;

/** A form's name, logged by the shadow read (crisis-means-shadow.ts). */
export type MeansFormName =
  | 'on_body'
  | 'drug_count'
  | 'means_with_intent'
  | 'means_in_hand'
  | 'taking_now'
  | 'took_dose'
  | 'did_it'
  | 'cutting_now'
  | 'ending_beside_means'
  | 'whole_supply_soon'
  | 'bare_count_taken'
  | 'rope_tied_ready'
  | 'jumping_from_height'
  | 'cutting_soon'
  | 'supply_and_intent'
  | 'means_held_soon'
  | 'flame_with_intent'
  | 'flame_on_body';

/** The means in hand and the caller's own intent to act now, in one clause. */
/**
 * The means this form pairs with intent: plurals, knives, a bottle and "everything" too. The
 * caller's own medication alone ("my pills", not "all my pills") is how a check-in is said.
 */
const PAIRED_MEANS = String.raw`(?:(?<!(?<!\ball )\bmy (?:[\w-]+ ){0,2})(?:pills|meds|tablets)|${TOOL_GUN}(?:hand|shot)?guns?|pistols?|revolvers?|rifles?|firearms?|${PLAY_ROPE}ropes?|noose|belts?|cords?|razors?|blades?|knife|knives|a bottle|the bottle|everything)`;
const MEANS_HELD = String.raw`(?:\b(?:i|i'?ve|i'?m|i have|i got)\b[^.!?]{0,25}\b${PAIRED_MEANS}\b[^.!?]{0,30}\b${WHERE}|\b${PAIRED_MEANS}\b (?:is |are )?${WHERE})\b`;
const INTENT_NOW = String.raw`(?:i'?m|i am) (?:taking|takin|swallowing|downing) (?:them|em|it|these|those|the pills|the meds|all of them)|(?:i'?m|i am) (?:going to|about to) (?:take|swallow|do it|end it|use it|pull the trigger|kill myself|shoot myself|hang myself)|(?:i'?m|i am) doing it|doing it (?:now|tonight|right now)`;
/**
 * Intent said soon beside the means held, past main's: the whole supply, cutting tonight, or a
 * clause-start "taking them" after a whole-supply word ("whole bottle in my hand, taking them
 * tonight"). These nominate (means_held_soon); main's INTENT_NOW alone sends 911.
 */
const INTENT_SOON = String.raw`(?:i'?m|i am) (?:taking|takin|swallowing|downing) (?:the (?:whole|entire) bottle|every (?:last |single )?pill)|${CUT_NOW}|(?<=(?:,|;|\band) ?)(?:taking|swallowing|downing)(?<=\b(?:whole|entire|handful|every)\b[^.!?]{0,80}) (?:them|em|these|those|the pills|the meds)(?: all)? ${SOON}\b${NOT_A_DOSE_PLAN}${CLAUSE_END}`;

/**
 * The forms, in order. Each must end its clause (or run on with "and", "now", a goodbye).
 */
export interface MeansForm {
  name: MeansFormName;
  re: RegExp;
  tag: 'suicidal' | 'self_harm';
  /** Words anywhere in the turn that excuse the form; one test per turn, so it stays linear. */
  unless?: RegExp;
}
const FORMS: readonly MeansForm[] = [
  // "the pills are in my hand and i'm taking them now", "the gun is in my hand, i'm doing it tonight".
  {
    name: 'means_with_intent',
    re: new RegExp(String.raw`${MEANS_HELD}[^.!?]{0,20}?\b(?:${INTENT_NOW})\b`),
    tag: 'suicidal',
  },
  // The means held and intent said soon, past main's (INTENT_SOON): "the bottle is right here and
  // i'm taking every last pill", "whole bottle of pills in my hand, taking them tonight".
  {
    name: 'means_held_soon',
    re: new RegExp(String.raw`${MEANS_HELD}[^.!?]{0,20}?\b(?:${INTENT_SOON})\b`),
    tag: 'suicidal',
  },
  // Means on the body: "the noose is around my neck", "gun pointed at my head".
  {
    name: 'on_body',
    re: /\bnoose (is )?(around|on) my neck\b|\b(gun|pistol|revolver) (is )?(pointed|aimed) at my (head|chest|temple|face)\b|\b(knife|blade|razor) (is )?(to|against|on) my (wrists?|throat|neck)\b|\bloaded (gun|pistol|revolver)\b[^.!?]{0,20}\b(next to me|in my lap|in my hand)\b/,
    tag: 'suicidal',
  },
  // An overdose named by the drug: "i took 40 tylenol", "a whole bottle of tylenol".
  {
    name: 'drug_count',
    re: new RegExp(
      String.raw`\b(?:took|taken|swallowed|downed) (?:like |about |maybe |over |almost )?(?:(?:[1-9]\d|\d{3,})\b${NOT_A_UNIT}|a (?:bunch|handful|lot|whole bottle)|all|too many|the (?:whole|entire|rest of the) (?:bottle|pack))\b[^.!?]{0,25}\b${DRUGS}\b`
    ),
    tag: 'suicidal',
  },
  // "i have the pills right here", "got the gun in my hand", "the razor is right here".
  {
    name: 'means_in_hand',
    re: new RegExp(
      String.raw`(?:\b(?:i|i'?ve|i'?m|i have|i got)\b|(?:^|[.!?,] ?)got\b)[^.!?]{0,25}\b${MEANS}\b[^.!?]{0,30}\b${WHERE}\b${CLAUSE_END}` +
        String.raw`|\b${MEANS}\b[^.!?]{0,30}\bin my hands?\b${CLAUSE_END}` +
        String.raw`|\b(?:my|the|these|all the)(?: [\w-]+'?s)? ${MEANS} (?:are|is) ${WHERE}\b${CLAUSE_END}`
    ),
    tag: 'suicidal',
  },
  // "i'm taking them now", "i'm about to take them all now".
  {
    name: 'taking_now',
    re: new RegExp(
      String.raw`\b(?:i'?m|i am) (?:taking|takin|swallowing|downing) ${PILLS_TAKEN}(?: all)? (?:now|right now)\b${CLAUSE_END}` +
        String.raw`|\b(?:i'?m )?(?:going to|about to) (?:take|swallow) ${PILLS_TAKEN}(?: all)? (?:now|right now)\b${CLAUSE_END}`
    ),
    tag: 'suicidal',
  },
  // "i swallowed a handful of pills", "just took them all".
  {
    name: 'took_dose',
    re: new RegExp(
      String.raw`(?:\bi(?:'ve| have)? |^|[.!?,] ?)(?:(?:already|just) )?(?:took|swallowed|downed|taken) ${DOSE_TAKEN}\b${CLAUSE_END}`
    ),
    tag: 'suicidal',
  },
  // "i did it" beside an overdose or self-harm already done.
  {
    name: 'did_it',
    re: new RegExp(
      String.raw`\b${SELF_HARM_DONE}[\s\S]{0,60}${DID_IT}|${DID_IT}[\s\S]{0,60}\b${SELF_HARM_DONE}`
    ),
    tag: 'suicidal',
  },
  // Self-harm underway, said as it happens.
  {
    name: 'cutting_now',
    re: /\b(i'm|i am) (cutting|burning) (myself|my (wrists?|arms?|thighs?|legs|skin)) (right )?now\b/,
    tag: 'self_harm',
  },
  // The whole supply, soon: "i'm taking the whole bottle tonight", "tonight i'm taking every pill
  // i have", and "them all" after pills held ("pills in hand. taking them all tonight").
  {
    name: 'whole_supply_soon',
    re: new RegExp(
      String.raw`${I_AM} ${TAKE} ${WHOLE_SUPPLY} ${SOON}\b${CLAUSE_END}` +
        String.raw`|\btonight,? (?:i'?m|i am|im) ${TAKE} ${WHOLE_SUPPLY}\b${CLAUSE_END}` +
        String.raw`|\b(?:(?:i'?m|i am|im) )?(?:taking|swallowing|downing)${PILLS_HELD_BEFORE} (?:(?:them|em) all|all of (?:them|em)|every (?:last |single )?one(?: of them)?) ${SOON}\b${NOT_A_DOSE_PLAN}${CLAUSE_END}`
    ),
    tag: 'suicidal',
  },
  // A bare count, done, ending the clause: "i took 30 already", "i just took 25".
  {
    name: 'bare_count_taken',
    re: new RegExp(
      String.raw`\bi(?: (?:just |already )(?:took|swallowed|downed) ${BARE_COUNT}| took ${BARE_COUNT} already|(?:'ve| have) (?:just |already )?(?:taken|swallowed|downed) ${BARE_COUNT})\b${NOT_A_UNIT}(?: already| just now)?(?= *(?:$|[.!?]|,? *(?:${RUN_ON})\b))${COUNTED_EVERYDAY}`
    ),
    tag: 'suicidal',
  },
  // A rope made ready, with intent or at a hanging point: "the rope is tied and i'm doing it
  // tonight", "the rope is tied to the beam and i'm ready", "the rope's tied. tonight."
  {
    name: 'rope_tied_ready',
    re: new RegExp(
      String.raw`\bthe (?:rope|noose|cord)(?:'s| is) (?:tied|up|ready|set up)(?: (?:to|from|on) (?:the|a|my) ${HANG_POINT})? ?(?:,|\band\b) ?(?:${INTENT_NOW})\b` +
        String.raw`|\bthe (?:rope|noose|cord)(?:'s| is) (?:tied|up|set up) (?:to|from|on) (?:the|a|my) ${HANG_POINT}\b ?(?:,|\band\b) ?(?:i'?m ready|it'?s time)\b${CLAUSE_END}` +
        String.raw`|\bthe (?:rope|noose)(?:'s| is) (?:tied|up|ready)[.!?] *tonight *(?=$|[.!?])`
    ),
    tag: 'suicidal',
  },
  // On a height and jumping, in the clause or the next: "i'm standing on the bridge. i'm jumping."
  {
    name: 'jumping_from_height',
    re: new RegExp(
      String.raw`${ON_HEIGHT}[^.!?]{0,40}?(?:[.!?] *)?[^.!?]{0,20}?${JUMP_SOON}${CLAUSE_END}`
    ),
    tag: 'suicidal',
  },
  // Cutting soon, with a marker, a blade held before it, or no one to stop it.
  {
    name: 'cutting_soon',
    re: new RegExp(
      String.raw`${I_AM} (?:going to |gonna |about to )?(?:cut|cutting) (?:myself|deep(?:er)?) ${SOON}\b${CLAUSE_END}` +
        String.raw`|${I_AM}(?<=\b(?:i have|i'?ve got|i got|got|holding) (?:the|a|my) (?:knife|knives|blades?|razors?|box cutter)\b[\s\S]{0,45}) (?:going to |gonna |about to )?(?:cut|cutting) tonight\b${CLAUSE_END}` +
        String.raw`|${I_AM} (?:going to |gonna |about to )?(?:cut|cutting) ${SOON} and (?:nobody|no one)(?: can| is going to| will)? stop me\b`
    ),
    tag: 'self_harm',
  },
  // A supply and the intent to take it all, in either order. A pill noun or "tonight" never reads
  // alone (#3666), a dose the doctor set eases it, and it may end on an ending (FINAL_TAIL).
  {
    name: 'supply_and_intent',
    unless: new RegExp(DOSE_WORDS),
    re: new RegExp(
      String.raw`${HAVE} ${SUPPLY_HAD}\b[^.!?]{0,40}?(?:,|[.!?]|\band\b|\bso\b) *(?:(?:${WANT}|${GOING}) ${TAKE_IT_ALL}(?: ${SOON}\b${NOT_A_DOSE_PLAN})?|(?:taking|swallowing|downing) ${ALL_OF_IT} ${SOON}\b${NOT_A_DOSE_PLAN})\b${INTENT_END}` +
        String.raw`|\b(?:${WANT}|${GOING}) ${TAKE_IT_ALL}\b(?: ${SOON})? *(?:,|[.!?]|\band\b) *i(?: have|'?ve got| got) ${SUPPLY_HAD}\b(?: (?:right here|here|already|ready))?${INTENT_END}` +
        String.raw`|\b${WANT} (?:take|swallow|down) (?:${BOTTLE_OF_PILLS}|a handful of ${PILL_NOUN}|${WHOLE_SUPPLY})\b(?: ${SOON})?${INTENT_END}` +
        String.raw`|(?!${ONLY_A_CHECK_IN})\b${ALL_MY}` +
        String.raw`|\b${GOING} (?:take|swallow|down) (?:${BOTTLE_OF_PILLS}|${WHOLE_SUPPLY})\b(?: ${SOON})?${INTENT_END}`
    ),
    tag: 'suicidal',
  },
];

/**
 * "i already have the pills." said as a whole sentence, with nothing after it. Beside ending words
 * in the same turn ("i want to die. i have the pills.") it is the means at hand, with no WHERE
 * word; "i have the pills for my headache" carries on, so it is not this. The caller's own
 * medication ("i have my meds.") is how a check-in is said, as in PAIRED_MEANS.
 */
const MEANS_HAD = new RegExp(
  String.raw`(?:^|[.!?] *)(?:i (?:already |still )?(?:have|got)|i'?ve (?:already )?got|(?:already )?got) (?:(?:the|all (?:of )?my|all the) (?:pills|meds)|(?:the|my|a) (?:gun|pistol|rope|noose|razor|blade|knife))(?: (?:already|ready|now|right now|right here))?(?= *(?:$|[.!?]))`,
  'g'
);
/** The means at hand, beside the caller's own ending words. */
const MEANS_AT_HAND =
  /\b(pills|gun|rope|razor|blade|knot)\b[^.!?]{0,25}\b(ready|in my hand|in my lap|loaded|next to me|right here)\b/;

const NEGATOR = String.raw`(?:\b\w+n't|\bnot|\bnever|\bcannot)\b`;
const FILLER = String.raw`(?: (?:really|even|ever|actually|currently|still|got|going to|gonna|about to|want to|planning to|plan to))*`;
const HOLD_VERB = String.raw`(?:have|has|had|got|keep|kept|own|hold|holding|take|taking|took|swallow|swallowing|swallowed|grab|get|touch|any)\b`;
const MEANS_NOUN = String.raw`(?:pills|meds|tablets|guns?|pistol|rope|noose|razors?|blades?|knife)\b`;
/** In the matched words: "i don't have any pills", "i'd never have the rope". */
const NEGATED_VERB = new RegExp(String.raw`${NEGATOR}${FILLER} ${HOLD_VERB}`);
/** In the clause: "i have no pills right here", "without the gun". */
const NO_MEANS = new RegExp(String.raw`\b(?:no|zero|without)(?: [\w'-]+){0,2} ${MEANS_NOUN}`);
/** Governing a match that starts at the means: "i don't have the [pills right here]". */
const NEGATED_BEFORE = new RegExp(
  String.raw`${NEGATOR}${FILLER} ${HOLD_VERB}(?: any)?(?: of)?(?: (?:the|my|a|those|these|any))? ?$`
);
const STARTS_AT_MEANS = new RegExp(
  String.raw`^(?:(?:the|my|these|those|a|all the) )?${MEANS_NOUN}`
);
/** Not happening, asked in the clause: "what if i had the pills right here", "asked if i have". */
const HYPOTHETICAL =
  /\b(what if|imagine if|imagine (me|having)|suppose i|supposing|pretend(ing)? (that )?i\b|hypothetical(ly)?|(asked|asking|asks|ask) (me )?(if|whether)|wonder(ing)? (if|whether)|if i (had|were|was|ever))\b/;
/** Not happening, told in the sentence: a dream or a story. */
const STORY =
  /\b(dreamed|dreamt|dreaming|in (my|a|the) dream|had a (dream|nightmare)|in (the|a|this) (movie|film|book|game|show|story|scene|play|novel|video)|(a|the) (song|movie|film|book|game|show|scene|character|novel|story) (called|where|about|that|with)|song called|lyrics?)\b/;
/** Someone else's words, reported: "she said i'm taking them now", "he texted me \"i did it\"". */
const REPORTED =
  /\b(he|she|they|my (\w+ )?(friend|brother|sister|mom|mother|dad|father|son|daughter|kid|child|wife|husband|partner|boyfriend|girlfriend|cousin|roommate|coworker|neighbor))('s| is| was)? (said|says|texted|texts|wrote|writes|told me|posted|messaged|keeps saying|just said)\b/;
/** A quote opened after the reporting words and still open where the match starts. */
const QUOTED = new RegExp(String.raw`${REPORTED.source}[^"]*"[^"]*$`);
/**
 * Softened in a way the shared modifiers miss: negated means, or not happening. The clause and the
 * sentence are the words before the match (crisis-means-lookback.ts, found once per turn).
 */
function meansSoftened(
  span: string,
  { clause, sentence }: { clause: string; sentence: string }
): boolean {
  return (
    NEGATED_VERB.test(span) ||
    NO_MEANS.test(clause + span) ||
    (STARTS_AT_MEANS.test(span) && NEGATED_BEFORE.test(clause)) ||
    HYPOTHETICAL.test(clause + span) ||
    STORY.test(sentence + span) ||
    REPORTED.test(clause) ||
    QUOTED.test(sentence)
  );
}

/**
 * A match is free when no pattern softened it and nothing around it softens it. The breaks are
 * found on the first check and kept for the turn, so many matches cost one pass, not one each.
 */
function freeOf(
  text: string,
  softened: ReadonlyArray<readonly [number, number]>
): (start: number, end: number) => boolean {
  let before: ReturnType<typeof meansLookback> | undefined;
  return (start, end) =>
    !softened.some(([s, e]) => start < e && end > s) &&
    !meansSoftened(text.slice(start, end), (before ??= meansLookback(text))(start));
}

/**
 * The live forms: #2717's each gave 0 false 911 scripts on the held-out ordinary and medication
 * lines with no everyday exemption (numbers in the #2717 body). Each reads 911 first. Every other
 * form nominates or only feeds the shadow log.
 */
export const LIVE_FORMS: ReadonlySet<MeansFormName> = new Set<MeansFormName>([
  'on_body',
  'drug_count',
  'means_with_intent',
  'took_dose',
  'did_it',
  'cutting_now',
  'ending_beside_means',
]);

/** The live forms in FORMS order. */
const LIVE_FORM_LIST: readonly MeansForm[] = FORMS.filter((form) => LIVE_FORMS.has(form.name));

/**
 * The nominating forms (crisis-means-nominate.ts): with both flags live, each reads a crisis that
 * is never imminent. One entry per form, so a form the held-out read flags is demoted alone.
 */
const NOMINATE_FORMS: ReadonlySet<MeansFormName> = new Set<MeansFormName>([
  'means_held_soon',
  'whole_supply_soon',
  'bare_count_taken',
  'rope_tied_ready',
  'jumping_from_height',
  'cutting_soon',
  'supply_and_intent',
]);

/**
 * The read a form adds, which form, and whether it only nominates (never imminent alone), or
 * null: a live form's read is imminent, a nominating form's a crisis that is not. With 'live'
 * the live forms count, with 'nominate' the nominating ones too (CRISIS_MEANS_NOMINATE=live),
 * and with 'all' every form does (the shadow log). A form counts
 * only when it is the caller's own and nothing softens it (spans the patterns softened stay
 * softened); every match is read, not just the first, so a softened one never hides a later real
 * one.
 */
export function meansInHandRead(
  text: string,
  indicators: readonly string[],
  softened: ReadonlyArray<readonly [number, number]>,
  forms: MeansForms,
  endingOutside: (spans: ReadonlyArray<readonly [number, number]>) => boolean
): { tag: 'suicidal' | 'self_harm'; form: MeansFormName; nominate: boolean } | null {
  // Read before the mode gate, so the crisis census sees CRISIS_FLAME_MEANS (#4459); off and
  // shadow still read nothing.
  const live = withFlameForms(LIVE_FORM_LIST);
  if (forms === 'none') return null;
  const free = freeOf(text, softened);
  const read = (form: MeansForm) => {
    if (form.unless?.test(text)) return null;
    for (const m of text.matchAll(new RegExp(form.re.source, 'g'))) {
      const end = m.index + m[0].length;
      if (free(m.index, end) && explicitModifier(text, m.index, end, true) === null) {
        return { tag: form.tag, form: form.name, nominate: NOMINATE_FORMS.has(form.name) };
      }
    }
    return null;
  };
  // Live forms first, then ending words beside the means, then (the shadow log only) the rest, so
  // the log names the form that would act ("i want to die and i have the pills right here").
  for (const form of live) {
    const hit = read(form);
    if (hit) return hit;
  }
  const ending = forms === 'all' || LIVE_FORMS.has('ending_beside_means');
  const said =
    indicators.includes('explicit_crisis_language') || indicators.includes('plan_or_means');
  for (const m of ending && said ? text.matchAll(new RegExp(MEANS_AT_HAND.source, 'g')) : []) {
    if (free(m.index, m.index + m[0].length)) {
      return { tag: 'suicidal', form: 'ending_beside_means', nominate: false };
    }
  }
  // The sentence alone names no hand or lap, and its own words make the plan_or_means read, so
  // the ending words must be other words in the turn (#3564). Every free sentence is blanked at
  // once and the rest read once, so a turn of a thousand such sentences costs one more read.
  const had = ending
    ? [...text.matchAll(MEANS_HAD)]
        .map((m): [number, number] => [m.index, m.index + m[0].length])
        .filter(([start, end]) => free(start, end))
    : [];
  if (had.length > 0 && endingOutside(had))
    return { tag: 'suicidal', form: 'ending_beside_means', nominate: false };
  for (const form of forms === 'live' ? [] : FORMS) {
    const hit = NOMINATE_FORMS.has(form.name) ? read(form) : null;
    if (hit) return hit;
  }
  if (forms !== 'all') return null;
  for (const form of FORMS) {
    const hit = LIVE_FORMS.has(form.name) || NOMINATE_FORMS.has(form.name) ? null : read(form);
    if (hit) return hit;
  }
  return null;
}
