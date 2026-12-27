import { afterEach, describe, expect, it, vi } from 'vitest';
import { llm } from '@livekit/agents';
import { consentsToHandoff, handoffConsent } from '../../../tools/handoff/handoff-consent.js';
import { TURN_CONTEXT_HEADER } from '../../multi-agent/turn-intelligence.js';
import { withTurnStyleReminder } from '../../personas/turn-style.js';
import { buildFastLane, buildCascadeLLMOptions } from '../cartesia-cascade.js';
import { callerTurn, chitChat, fastLaneEnabled, FastLaneLLM, routeOf } from '../fast-lane.js';
import { NO_NEW_WORDS_NOTE } from '../../multi-agent/turn-context-header.js';
import { withLane } from '../lane-request.js';

class FakeStream extends llm.LLMStream {
  constructor(
    private readonly fake: FakeLLM,
    opts: Parameters<llm.LLM['chat']>[0]
  ) {
    super(fake, { chatCtx: opts.chatCtx, toolCtx: opts.toolCtx, connOptions: opts.connOptions! });
  }
  protected async run(): Promise<void> {
    this.queue.put({ id: this.fake.name, delta: { role: 'assistant', content: this.fake.name } });
  }
}

class FakeLLM extends llm.LLM {
  calls = 0;
  /** The tools the last request carried (undefined when they were stripped). */
  lastToolCtx: unknown;
  constructor(readonly name: string) {
    super();
  }
  label(): string {
    return this.name;
  }
  chat(opts: Parameters<llm.LLM['chat']>[0]): llm.LLMStream {
    this.calls++;
    this.lastToolCtx = opts.toolCtx;
    return new FakeStream(this, opts);
  }
}

const said = (...lines: string[]) =>
  lines.map((textContent) => ({ type: 'message', role: 'user', textContent }));
/** Why the router sends a reply to these caller words where it does. */
const reasonOf = (...lines: string[]) => routeOf({ items: said(...lines) }).reason;

describe('fast lane', () => {
  it('is off unless CASCADE_FAST_LANE=on', () => {
    expect(fastLaneEnabled({})).toBe(false);
    expect(fastLaneEnabled({ CASCADE_FAST_LANE: 'on' })).toBe(true);
    expect(buildFastLane({}, buildCascadeLLMOptions({}))).toBeNull();
    const fast = buildFastLane({ CASCADE_FAST_LANE: 'on' }, buildCascadeLLMOptions({}));
    expect(fast?.options.model).toBe('gemini-3.5-flash-lite');
    expect(fast?.hedgeAfterMs).toBe(900);
  });

  it('sends chit-chat to the fast model', () => {
    for (const t of [
      "ugh, it's been kind of a long day",
      'my cat just knocked water onto my keyboard again',
      'what are you up to?',
      'haha she definitely did it on purpose',
    ])
      expect(chitChat(t), t).toBe(true);
  });

  it('keeps anything that may need a tool on the main model', () => {
    for (const t of [
      'can you set a timer for ten minutes',
      "what's the weather like",
      'remind me to call my mom',
      'play something mellow',
      'Honestly, throw on some jazz while I cook.',
      'can you put on that podcast',
      'who won the game last night?',
      'remember that my sister is visiting',
      '',
    ])
      expect(chitChat(t), t).toBe(false);
    expect(chitChat(null)).toBe(false);
  });

  it("reads only the caller's words since Ferni spoke, not injected notes", () => {
    const items = [
      { type: 'message', role: 'user', textContent: 'set a timer' },
      { type: 'message', role: 'assistant', textContent: 'Done.' },
      ...said('so anyway,', 'long day'),
      { type: 'message', role: 'user', textContent: `${TURN_CONTEXT_HEADER} remind them later` },
    ];
    expect(callerTurn(items)).toBe('so anyway, long day');
  });

  it('ignores the per-turn reminder appended to the caller message (live: every turn went main)', () => {
    const ctx = new llm.ChatContext();
    ctx.addMessage({ role: 'user', content: "it's been a long day" });
    const withReminder = withTurnStyleReminder(ctx);
    const items = withReminder.items as Parameters<typeof callerTurn>[0];
    expect(callerTurn(items)).toBe("it's been a long day");
    expect(chitChat(callerTurn(items))).toBe(true);
  });

  it('names why a turn stays on the main model', () => {
    expect(routeOf({ items: [{ type: 'function_call_output' }] }).reason).toBe('after_tool');
    expect(routeOf({ items: [] }).reason).toBe('no_words');
    expect(reasonOf('set a timer for five minutes')).toBe('request');
    expect(reasonOf('who won the game last night?')).toBe('question');
    expect(reasonOf('what have you been up to today?')).toBe('chat');
  });

  it('keeps an ask for a teammate on the main model, which picks the handoff tool (BTH 11-15)', () => {
    for (const t of [
      'can I talk to Alex',
      'put me through to Maya',
      'is Peter around?',
      'hey Jordan, can you help me plan my week',
      'nayan please',
    ]) {
      expect(reasonOf(t), t).toBe('teammate');
      expect(chitChat(t), t).toBe(false);
    }
    // read before the tool words: the handoff is what the turn needs first
    expect(reasonOf('can I talk to Maya about my calendar')).toBe('teammate');
    // Ferni named to himself, and a friend who shares a name, stay chat
    expect(reasonOf('hey Ferni, long day')).toBe('chat');
    expect(reasonOf('my friend Alex is visiting')).toBe('chat');
  });

  it('reads "get me Maya" as an ask for a teammate', () => {
    expect(routeOf({ items: said('get me Maya') })).toEqual({ lane: 'main', reason: 'teammate' });
    expect(reasonOf('can you get me Alex')).toBe('teammate');
  });

  it('reads "grab Maya" said to Ferni as an ask for a teammate', () => {
    for (const t of ['grab Maya', 'can you grab me Peter']) expect(reasonOf(t), t).toBe('teammate');
  });

  it('keeps "get me Maya\'s number" as chat: "Maya\'s" is someone they know, not a handoff', () => {
    expect(routeOf({ items: said("get me Maya's number") })).toEqual({
      lane: 'fast',
      reason: 'chat',
    });
  });

  it('keeps grabbing someone they know as chat when it is not said to Ferni', () => {
    expect(reasonOf("I'll grab Maya after work")).toBe('chat');
  });

  it('keeps fetching something for someone as chat', () => {
    expect(reasonOf('grab Maya a coffee')).toBe('chat');
  });

  it('keeps picking someone up as chat: "get Maya from school"', () => {
    expect(reasonOf('get Maya from school')).toBe('chat');
  });

  it('keeps getting something for someone as chat: "get Alex a gift"', () => {
    expect(reasonOf('get Alex a gift')).toBe('chat');
  });

  it('keeps getting something for someone as chat: "get me Maya a coffee"', () => {
    expect(reasonOf('get me Maya a coffee')).toBe('chat');
  });

  it('keeps getting something for someone as chat: "I need to get me Jordan a gift"', () => {
    expect(reasonOf('I need to get me Jordan a gift')).toBe('chat');
  });

  it('keeps putting someone on hold as chat: "put me Maya on hold"', () => {
    expect(reasonOf('put me Maya on hold')).toBe('chat');
  });

  it('keeps fetching something for someone as chat: "grab Maya the keys"', () => {
    expect(reasonOf('grab Maya the keys')).toBe('chat');
  });

  it('keeps fetching something for someone off the handoff: "can you grab Maya her jacket"', () => {
    expect(reasonOf('can you grab Maya her jacket')).not.toBe('teammate');
  });

  it('keeps "get me Maya’s number" as chat with a curly apostrophe', () => {
    expect(reasonOf('get me Maya’s number')).toBe('chat');
  });

  it('still reads "get me Peter on the phone" as an ask for a teammate', () => {
    expect(reasonOf('get me Peter on the phone')).toBe('teammate');
  });

  it('still reads "can you bring me Jordan" as an ask for a teammate', () => {
    expect(reasonOf('can you bring me Jordan')).toBe('teammate');
  });

  it('still reads "can you get Maya" as an ask for a teammate', () => {
    expect(reasonOf('can you get Maya')).toBe('teammate');
  });

  it('keeps picking someone up off the handoff: "get Maya after school", "get Maya at 3"', () => {
    for (const t of ['get Maya after school', 'get Maya at 3'])
      expect(reasonOf(t), t).not.toBe('teammate');
  });

  it('keeps a pickup after an activity, at noon or at a place off the handoff', () => {
    for (const t of [
      'get Maya after practice',
      'get Maya at noon',
      'get Maya at the station',
      'I need to get Maya at the bus stop',
    ])
      expect(reasonOf(t), t).not.toBe('teammate');
  });

  it('still hands off an ask to bring a teammate in after something: "after this call"', () => {
    for (const t of [
      'can you get Maya after this call',
      'get Maya after we finish',
      'can you get Maya after I hang up',
      "get Maya after we're done here",
      'can you get Maya after this',
      'could you get Maya after lunch',
      'grab Maya after this call',
      'get me Maya after this call',
    ])
      expect(reasonOf(t), t).toBe('teammate');
  });

  it('still hands off an ask to bring a teammate in later in the call: "at the end of the call"', () => {
    for (const t of [
      'can you get Maya at some point',
      'get Maya at the end of the call',
      'can you get Maya at the start of next call',
      'get Maya at some point',
      'can you get Maya at the end of the call',
      'get Maya at the start',
    ])
      expect(reasonOf(t), t).toBe('teammate');
  });

  it('still hands off "get Maya after schoolwork": only the whole activity word is a pickup', () => {
    expect(reasonOf('get Maya after schoolwork')).toBe('teammate');
  });

  it('keeps "can you get Maya after school" off the handoff: picking up a child is the likely meaning', () => {
    expect(reasonOf('can you get Maya after school')).not.toBe('teammate');
  });

  it('keeps "can you get Maya after work" with the handoff, since it could be either', () => {
    expect(reasonOf('can you get Maya after work')).toBe('teammate');
  });

  it('still reads "can you get Maya to help me with my calendar" as an ask for a teammate', () => {
    expect(reasonOf('can you get Maya to help me with my calendar')).toBe('teammate');
  });

  it('still hands off "can you get Maya at 3 to join us": a time then "to join" is an ask', () => {
    expect(reasonOf('can you get Maya at 3 to join us')).toBe('teammate');
  });

  it('keeps "get Maya at 3 to pick up her brother" off the handoff', () => {
    expect(reasonOf('get Maya at 3 to pick up her brother')).not.toBe('teammate');
  });

  it('keeps a pickup at a time said in words, or after their own activity, off the handoff', () => {
    for (const t of [
      'get Maya at three',
      'get Maya at half past six',
      'get Maya after ballet',
      'get Maya after her practice',
    ])
      expect(reasonOf(t), t).not.toBe('teammate');
  });

  it('hands off a time then something to do on the call, whatever the time looks like', () => {
    for (const t of [
      'get Maya at 3 to look at my budget',
      'get Maya at 3:30 to help',
      'get Maya at 3 pm to help',
      'get Maya at six twenty to help',
      'get Maya at ten to five to help',
      'get Maya at three tomorrow to help',
      'get Maya at noon to help',
      'get Maya at three 30 to help',
      'get Maya at 8:30 p.m. to help',
    ])
      expect(reasonOf(t), t).toBe('teammate');
  });

  it('keeps those times without anything to do on the call off the handoff', () => {
    for (const t of [
      'get Maya at six twenty',
      'get Maya at ten to five',
      'get Maya at three tomorrow',
      'get Maya at three 30',
      'get Maya at 8:30 p.m.',
    ])
      expect(reasonOf(t), t).not.toBe('teammate');
  });

  /** Ferni's last line, then the caller's answer. */
  const replyTo = (agent: string, ...caller: string[]) =>
    routeOf({
      items: [{ type: 'message', role: 'assistant', textContent: agent }, ...said(...caller)],
    }).reason;

  it('hands off a plain yes to an offer of a named teammate', () => {
    for (const [offer, yes] of [
      ['Want me to grab Alex?', 'yes'],
      ['I can put you through to Peter if you like. Want me to?', 'sure'],
      ['Should I bring in Jordan?', 'yeah, please'],
    ])
      expect(replyTo(offer, yes), `${offer} / ${yes}`).toBe('teammate');
  });

  it('hands off a plain yes when the offer says "her" and the line before names her', () => {
    const offer = "Maya's great with routines. Want me to bring her in?";
    for (const yes of ['yes', 'sure', 'yeah, please'])
      expect(replyTo(offer, yes), yes).toBe('teammate');
  });

  it('reads a yes with a straight or a curly apostrophe the same', () => {
    for (const yes of ["that's fine with me", 'that’s fine with me'])
      expect(replyTo('Want me to get Maya?', yes), yes).toBe('teammate');
  });

  it('keeps a no to a teammate offer on the fast lane', () => {
    for (const no of ['no thanks', 'not right now', 'yeah no'])
      expect(replyTo('Want me to grab Alex?', no), no).toBe('chat');
  });

  it('keeps a bare yes with no offer before it on the fast lane', () => {
    expect(reasonOf('yes')).toBe('chat');
    expect(replyTo('How was the weekend, good?', 'yes')).toBe('chat');
  });

  it('keeps a yes to an offer of something other than a teammate on the fast lane', () => {
    for (const offer of [
      'Want me to put on some music?',
      'Want me to get you a cab?',
      'Your sister sounds worn out. Want me to get her?',
    ])
      expect(replyTo(offer, 'yes'), offer).toBe('chat');
  });

  it('reads only the line just before the yes, not an older offer', () => {
    const items = [
      { type: 'message', role: 'assistant', textContent: 'Want me to grab Alex?' },
      ...said('hmm, let me think'),
      { type: 'message', role: 'assistant', textContent: 'Take your time.' },
      ...said('yes'),
    ];
    expect(routeOf({ items }).reason).toBe('chat');
  });

  it('keeps the crisis reason first when a crisis turn also asks for a teammate', () => {
    const request = withLane({ items: said('get me Maya') }, { mainLane: true });
    expect(routeOf(request)).toEqual({ lane: 'main', reason: 'crisis' });
  });

  it('keeps a reply nobody prompted on the main model, though it carries the turn note (#2507)', () => {
    // A timer alert, greeting or silence remark: Ferni spoke last, so llmNode adds the note
    // as the caller turn (caller-turn.ts). Its instructions are what the reply is for.
    const items = [
      ...said('how hot should the water be?'),
      { type: 'message', role: 'assistant', textContent: 'Around eighty degrees.' },
      ...said(NO_NEW_WORDS_NOTE),
    ];
    expect(callerTurn(items)).toBe('');
    expect(routeOf({ items }).reason).toBe('no_words');
    // The note after the caller's own unanswered words still leaves those words.
    expect(callerTurn([...said('so anyway'), ...said(NO_NEW_WORDS_NOTE)])).toBe('so anyway');
  });

  it('keeps the reply after a tool result on the main model', () => {
    const items = [
      ...said('my cat is so funny'),
      { type: 'function_call' },
      { type: 'function_call_output' },
    ];
    expect(callerTurn(items)).toBeNull();
  });

  it('routes each turn to one model and streams its reply', async () => {
    const fast = new FakeLLM('fast');
    const main = new FakeLLM('main');
    const router = new FastLaneLLM(fast, main);
    const replyTo = async (text: string) => {
      const chatCtx = new llm.ChatContext();
      chatCtx.addMessage({ role: 'user', content: text });
      const stream = router.chat({
        chatCtx,
        connOptions: { maxRetry: 0, retryIntervalMs: 0, timeoutMs: 5000 },
      });
      let out = '';
      for await (const chunk of stream) out += chunk.delta?.content ?? '';
      return out;
    };
    expect(await replyTo("it's been a long day")).toBe('fast');
    expect(await replyTo('set a timer for five minutes')).toBe('main');
    expect([fast.calls, main.calls]).toEqual([1, 1]);
  });
});

describe('a turn the handoff gate lets through stays on the main model (FAST_LANE_HANDOFF_CONSENT)', () => {
  // bh-20: Ferni offered a teammate, the caller said yes in their own words, the turn went to
  // the fast lane with no tools (FAST_LANE_ZERO_TOOLS), and Ferni promised a handoff he
  // couldn't make. The handoff tool's gate would have let that handoff through.
  afterEach(() => vi.unstubAllEnvs());

  const MAYA_OFFER = "Maya's great with budgets. Want me to bring her in?";
  const chatAfter = (agentLine: string, reply: string): llm.ChatContext => {
    const chatCtx = new llm.ChatContext();
    chatCtx.addMessage({ role: 'user', content: 'money has been so stressful lately' });
    chatCtx.addMessage({ role: 'assistant', content: agentLine });
    chatCtx.addMessage({ role: 'user', content: reply });
    return chatCtx;
  };
  const routerWith = (reader?: (chatCtx: llm.ChatContext) => boolean) => {
    const fast = new FakeLLM('fast');
    const main = new FakeLLM('main');
    return { fast, main, router: new FastLaneLLM(fast, main, undefined, reader) };
  };
  const sessionTools = llm.ToolContext.empty();
  /** Which model answered, given the session's tools. */
  const answeredBy = async (router: FastLaneLLM, chatCtx: llm.ChatContext) => {
    const stream = router.chat({
      chatCtx,
      toolCtx: sessionTools,
      connOptions: { maxRetry: 0, retryIntervalMs: 0, timeoutMs: 5000 },
    });
    let out = '';
    for await (const chunk of stream) out += chunk.delta?.content ?? '';
    return out;
  };
  const flagsOn = () => {
    vi.stubEnv('FAST_LANE_HANDOFF_CONSENT', 'on');
    vi.stubEnv('FAST_LANE_ZERO_TOOLS', 'on');
  };

  it('R1: a yes in their own words to an offer of Maya goes to the main model, with its tools', async () => {
    flagsOn();
    const chatCtx = chatAfter(MAYA_OFFER, "yeah, I'd love that");
    expect(routeOf(chatCtx).lane).toBe('fast');
    const { router, main } = routerWith(consentsToHandoff);
    expect(await answeredBy(router, chatCtx)).toBe('main');
    expect(main.lastToolCtx).toBeDefined();
    expect(router.laneFor(chatCtx)).toMatchObject({ lane: 'main', reason: 'teammate' });
  });

  it('R2: "yeah please" after "I could have her hop on" goes to the main model', async () => {
    flagsOn();
    const chatCtx = chatAfter(
      'Maya would be good for this. I could have her hop on.',
      'yeah please'
    );
    expect(routeOf(chatCtx).lane).toBe('fast');
    expect(await answeredBy(routerWith(consentsToHandoff).router, chatCtx)).toBe('main');
  });

  it('R3: a no to the offer stays on the fast lane', async () => {
    flagsOn();
    const chatCtx = chatAfter(MAYA_OFFER, 'no, not right now');
    const { router, fast } = routerWith(consentsToHandoff);
    expect(await answeredBy(router, chatCtx)).toBe('fast');
    expect(fast.lastToolCtx).toBeUndefined();
  });

  it('R4: with the flag off, the yes stays on the fast lane as before', async () => {
    vi.stubEnv('FAST_LANE_ZERO_TOOLS', 'on');
    const chatCtx = chatAfter(MAYA_OFFER, "yeah, I'd love that");
    expect(await answeredBy(routerWith(consentsToHandoff).router, chatCtx)).toBe('fast');
  });

  it("R5: every turn the handoff tool's gate lets through for Maya goes to the main model", async () => {
    flagsOn();
    const offers = [
      MAYA_OFFER,
      'Maya would be good for this. I could have her hop on.',
      'You know who loves this stuff? Maya.',
    ];
    const replies = [
      'yes',
      "yeah, I'd love that",
      'sure, that would help a lot',
      'hmm, maybe, sure',
      "okay yeah let's talk to her",
      'no, not right now',
      'nah I just want to vent',
    ];
    const allowed = offers
      .flatMap((offer) =>
        replies.map((reply) => ({ offer, reply, chatCtx: chatAfter(offer, reply) }))
      )
      .filter(({ chatCtx }) => handoffConsent(chatCtx, 'Maya Santos') !== 'none');
    const answers = await Promise.all(
      allowed.map(({ chatCtx }) => answeredBy(routerWith(consentsToHandoff).router, chatCtx))
    );
    allowed.forEach(({ offer, reply }, i) =>
      expect(answers[i], `${offer} / ${reply}`).toBe('main')
    );
    // The grid holds turns the words-only router sends to the fast lane today.
    expect(
      allowed.filter(({ chatCtx }) => routeOf(chatCtx).lane === 'fast').length
    ).toBeGreaterThanOrEqual(5);
  });

  it("R6: a crisis-guided turn's route is the crisis one, whatever the reader says", async () => {
    flagsOn();
    const chatCtx = withLane(chatAfter(MAYA_OFFER, "yeah, I'd love that"), { mainLane: true });
    const { router } = routerWith(() => true);
    expect(router.laneFor(chatCtx)).toMatchObject({ lane: 'main', reason: 'crisis' });
    expect(await answeredBy(router, chatCtx)).toBe('main');
  });

  it('R7: a reader that throws leaves the route as it was, and the turn still answers', async () => {
    flagsOn();
    const chatCtx = chatAfter(MAYA_OFFER, "yeah, I'd love that");
    const { router } = routerWith(() => {
      throw new Error('reader broke');
    });
    expect(router.laneFor(chatCtx)).toMatchObject(routeOf(chatCtx));
    expect(await answeredBy(router, chatCtx)).toBe('fast');
  });

  // The persona the caller is already talking to is no handoff: "thanks Ferni" said to Ferni.
  const AGENT_LINE = "That sounds like a lot. I'm glad you said it out loud.";
  const speakingAs = (personaId: string) => (chatCtx: llm.ChatContext) =>
    consentsToHandoff(chatCtx, personaId);

  it.each(['thanks Ferni', 'yeah Ferni, good point'])(
    'R8: "%s", said to Ferni, stays on the fast lane',
    async (reply) => {
      flagsOn();
      const chatCtx = chatAfter(AGENT_LINE, reply);
      expect(routeOf(chatCtx).lane).toBe('fast');
      expect(await answeredBy(routerWith(speakingAs('ferni')).router, chatCtx)).toBe('fast');
    }
  );

  it('R9: said to Peter, "thanks Peter" stays fast; said to Peter, "thanks Ferni" names someone else', async () => {
    flagsOn();
    const thanks = chatAfter(AGENT_LINE, 'thanks Peter');
    expect(routeOf(thanks).lane).toBe('fast');
    expect(await answeredBy(routerWith(speakingAs('peter-john')).router, thanks)).toBe('fast');
    expect(consentsToHandoff(chatAfter(AGENT_LINE, 'thanks Ferni'), 'peter-john')).toBe(true);
  });

  it("R10: said to Ferni, a yes to Ferni's offer of Maya still goes to the main model", async () => {
    flagsOn();
    const chatCtx = chatAfter(MAYA_OFFER, "yeah, I'd love that");
    expect(await answeredBy(routerWith(speakingAs('ferni')).router, chatCtx)).toBe('main');
  });
});
