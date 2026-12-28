/**
 * OPENER_GATE_TIC_WORDS on the opener gate: "Seriously," "Totally!" and
 * "Literally." said as a reaction count like a reaction word at the start, and a
 * last sentence that is only one of them is dropped, unless the reply holds
 * safety wording. Off, the gate is exactly as before.
 */
import { ReadableStream, type ReadableStreamDefaultController } from 'node:stream/web';
import { setImmediate as nextTick } from 'node:timers/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { OPENER_EVERY, OpenerGate } from '../opener-gate.js';
import type { ReplyChunk } from '../reply-chunks.js';

/** early, playful, stockAck, ticWords: the production gate with only this flag changed. */
const gate = (tic = true, early = true) => new OpenerGate(OPENER_EVERY, early, false, false, tic);

/** A gate whose one kept reaction word is spent, so the next opener is not due. */
function spent(tic = true, early = true): OpenerGate {
  const g = gate(tic, early);
  g.decide('Oh, okay.');
  return g;
}

/** Every chunk out of the gate for `pieces` streamed in. */
async function through(g: OpenerGate, pieces: ReplyChunk[]): Promise<ReplyChunk[]> {
  const input = new ReadableStream<ReplyChunk>({
    start(c) {
      for (const p of pieces) c.enqueue(p);
      c.close();
    },
  });
  const out: ReplyChunk[] = [];
  for await (const chunk of g.wrap(input) as unknown as AsyncIterable<ReplyChunk>) out.push(chunk);
  return out;
}

const words = (out: ReplyChunk[]) => out.filter((c) => typeof c === 'string').join('');
/** The reply one way in a piece, one word at a time, both opening paths. */
const ways = (reply: string) => [[reply], reply.split(/(?<= )/)];
const said = async (reply: string, tic = true): Promise<string[]> => {
  const out: string[] = [];
  for (const early of [true, false]) {
    for (const pieces of ways(reply)) {
      // eslint-disable-next-line no-await-in-loop -- one stream at a time
      out.push(words(await through(gate(tic, early), pieces)));
    }
  }
  return out;
};
/** Every reply comes out word for word, every way it can stream. */
const keeps = async (replies: string[], tic = true): Promise<void> => {
  const heard = await Promise.all(replies.map((reply) => said(reply, tic)));
  heard.forEach((outs, i) => {
    for (const s of outs) expect(s).toBe(replies[i]);
  });
};

const USAGE = { usage: { completionTokens: 12 } };

describe('OPENER_GATE_TIC_WORDS: intensifiers at the start', () => {
  it('O1/O4: drops a reaction intensifier followed by punctuation', () => {
    expect(spent().decide("Seriously, that's huge.")).toBe("That's huge.");
    expect(spent().decide("Totally! I'd love that.")).toBe("I'd love that.");
    expect(spent().decide('Literally. Every time.')).toBe('Every time.');
  });

  it('O2/O3: keeps an intensifier that is part of the sentence', () => {
    for (const real of ['Totally different thing.', 'Literally everyone came.']) {
      expect(spent().decide(real)).toBe(real);
    }
  });

  it('O5: keeps "Seriously?", which asks', () => {
    expect(spent().decide('Seriously? No way.')).toBe('Seriously? No way.');
  });

  it('O6: shares the one-in-OPENER_EVERY budget with reaction words', () => {
    const g = gate();
    expect(g.decide("Seriously, that's huge.")).toBe("Seriously, that's huge.");
    expect(g.decide('Oh, that is wild.')).toBe('That is wild.');
    expect(g.decide('Totally! Go for it.')).toBe('Go for it.');
  });

  it('O7: waits for the word after "Seriously," but not after "Totally different"', async () => {
    async function firstOutAfter(g: OpenerGate, pieces: string[]): Promise<number> {
      let push!: ReadableStreamDefaultController<string>;
      const input = new ReadableStream<string>({ start: (c) => void (push = c) });
      const out: string[] = [];
      const reading = (async () => {
        for await (const c of g.wrap(input) as unknown as AsyncIterable<string>) out.push(c);
      })();
      let after = pieces.length + 1;
      for (const [i, piece] of pieces.entries()) {
        push.enqueue(piece);
        // eslint-disable-next-line no-await-in-loop -- one piece at a time, as the model streams
        await nextTick();
        if (after > pieces.length && out.length > 0) after = i + 1;
      }
      push.close();
      await reading;
      return after;
    }
    expect(await firstOutAfter(spent(), ['Seri', 'ously, ', "that's ", 'huge.'])).toBe(3);
    expect(await firstOutAfter(spent(), ['Totally', ' different ', 'thing.'])).toBe(2);
  });

  it('O8: a guided reply loses at most its leading tic word', async () => {
    expect(spent().decide('Seriously, please call or text 988 right now.')).toBe(
      'Please call or text 988 right now.'
    );
    const reply = 'Seriously, please call or text 988 right now. Seriously.';
    expect(words(await through(spent(), [reply]))).toBe(
      'Please call or text 988 right now. Seriously.'
    );
  });

  it('O9: "Seriously please call 988", with no punctuation after it, is unchanged', async () => {
    const reply = 'Seriously please call 988';
    expect(spent().decide(reply)).toBe(reply);
    expect(words(await through(spent(), ways(reply)[1]))).toBe(reply);
  });

  it('P1: with FERNI_PLAYFUL on, an intensifier is still a reaction word, first and last', async () => {
    const playful = () => new OpenerGate(OPENER_EVERY, true, true, false, true);
    const g = playful();
    g.decide('Oh, okay.');
    expect(g.decide("Seriously, that's huge.")).toBe("That's huge.");
    expect(g.decide("Totally! I'd love that.")).toBe("I'd love that.");
    expect(g.decide('Totally different thing.')).toBe('Totally different thing.');
    expect(words(await through(playful(), ["That's a big step. Seriously."]))).toBe(
      "That's a big step."
    );
  });
});

describe('OPENER_GATE_TIC_WORDS: a last tic sentence', () => {
  it('C1/C2: drops a last sentence that is only an intensifier', async () => {
    for (const s of await said("That's a big step. Seriously."))
      expect(s).toBe("That's a big step.");
    for (const s of await said('Go easy on yourself this week. Totally!')) {
      expect(s).toBe('Go easy on yourself this week.');
    }
    for (const s of await said('You did the hard part.  Literally…')) {
      expect(s).toBe('You did the hard part.');
    }
  });

  it('C3/C9: keeps every word of a reply with safety wording', async () => {
    await keeps([
      'Please call or text 988. Seriously.',
      'Are you somewhere safe right now? Seriously.',
    ]);
  });

  it('C4/C5/C8: keeps "seriously" inside a sentence, alone, or asked', async () => {
    await keeps([
      'I take that seriously.',
      'Seriously.',
      "That's a big step. Seriously?",
      "That's a big step. Seriously, though, rest.",
    ]);
  });

  it('C6: waits across chunks only while the tail may still be a tic', async () => {
    expect(words(await through(gate(), ["That's a big step. Ser", 'iously.']))).toBe(
      "That's a big step."
    );
    expect(words(await through(gate(), ["That's a big step. Ser", 'ena called.']))).toBe(
      "That's a big step. Serena called."
    );
    expect(words(await through(gate(), ["That's a big step.", ' ', 'Totally', '!']))).toBe(
      "That's a big step."
    );
  });

  it('C7: a chunk after the tail still comes out, in order, without the tail', async () => {
    const out = await through(gate(), ["That's a big step.", ' Seriously.', USAGE]);
    expect(words(out)).toBe("That's a big step.");
    expect(out.at(-1)).toBe(USAGE);
    const kept = await through(gate(), ["That's a big step.", ' Ser', USAGE, 'ena called.']);
    expect(kept.map((c) => (typeof c === 'string' ? c : 'USAGE')).join('|')).toBe(
      "That's a big step.| Ser|USAGE|ena called."
    );
  });

  it('C10: checks each sentence before the tail for safety wording, not the whole', async () => {
    const reply = "How are you feeling about it? That's a big step. Seriously.";
    for (const s of await said(reply)) expect(s).toBe(reply);
  });

  it('M3: keeps a last sentence that only holds a tic word, "I take that seriously."', async () => {
    const reply = "That's a big step. I take that seriously.";
    expect(words(await through(gate(), [reply]))).toBe(reply);
    expect(words(await through(gate(), ways(reply)[1]))).toBe(reply);
  });

  it('C11: keeps a tail that goes on past the intensifier, however it arrives', async () => {
    const replies = [
      "That's a big step. Seriously. You earned it.",
      "That's a big step. Seriously proud of you.",
      'Go easy on yourself this week. Totally worth it!',
    ];
    await keeps(replies);
    const asOneChunk = await Promise.all(
      replies.map(async (reply) => {
        const at = reply.indexOf('. ') + 1;
        return words(await through(gate(), [reply.slice(0, at), reply.slice(at)]));
      })
    );
    expect(asOneChunk).toEqual(replies);
  });
});

describe('OPENER_GATE_TIC_WORDS off, and words it leaves alone', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('F1: off, every intensifier goes through', async () => {
    expect(spent(false).decide("Seriously, that's huge.")).toBe("Seriously, that's huge.");
    expect(spent(false).decide("Totally! I'd love that.")).toBe("Totally! I'd love that.");
    await keeps(
      ["That's a big step. Seriously.", 'Go easy on yourself this week. Totally!'],
      false
    );
  });

  it('F1: reads the flag from the env, off when unset', async () => {
    vi.stubEnv('OPENER_GATE_TIC_WORDS', '');
    const reply = "That's a big step. Seriously.";
    expect(words(await through(new OpenerGate(OPENER_EVERY, true, false, false), [reply]))).toBe(
      reply
    );
    vi.stubEnv('OPENER_GATE_TIC_WORDS', 'on');
    expect(words(await through(new OpenerGate(OPENER_EVERY, true, false, false), [reply]))).toBe(
      "That's a big step."
    );
  });

  it('H1: "Honestly," "Okay," and a last "Honestly." are untouched', async () => {
    for (const tic of [true, false]) {
      expect(spent(tic).decide("Honestly, that's huge.")).toBe("Honestly, that's huge.");
      expect(spent(tic).decide("Okay, here's the thing.")).toBe("Okay, here's the thing.");
    }
    await Promise.all([true, false].map((tic) => keeps(["That's a big step. Honestly."], tic)));
  });
});
