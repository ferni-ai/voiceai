/**
 * ferni.ai's "Ask me anything" box (apps/website/ferni-website/src/js/ai-powered-landing.js)
 * showed the server's answer by writing it into innerHTML. The answer comes from the model,
 * which writes what a visitor's question steers it to, so markup in it ran on the page
 * (#3694). The same went for the team cards' persona replies. Here the script runs in a small
 * fake browser that records every HTML write: an answer holding markup must reach the page
 * only as text. The page loads as a visitor's does: DOMContentLoaded runs init, which reads the
 * cookie choice. The visitor has accepted cookies, so questions reach the server, except in
 * the row where they have not, which gets the script's offline answer and no server call.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const SCRIPT = readFileSync(
  join(process.cwd(), 'apps/website/ferni-website/src/js/ai-powered-landing.js'),
  'utf8'
);

const INJECTED = '<img src=x onerror="window.hit = 1">';

type Child = FakeElement | string;

interface FakeElement {
  tagName: string;
  className: string;
  href: string;
  value: string;
  style: Record<string, string>;
  children: Child[];
  textContent: string;
  innerHTML: string;
  click: () => unknown;
  [key: string]: unknown;
}

function textOf(child: Child): string {
  return typeof child === 'string' ? child : child.textContent;
}

/** A page whose elements keep their children and text, and log every HTML string written. */
function fakePage() {
  const htmlWrites: string[] = [];
  const created: FakeElement[] = [];
  const element = (tag: string): FakeElement => {
    let ownText = '';
    const listeners: Record<string, Array<() => unknown>> = {};
    const el: FakeElement = {
      tagName: tag.toUpperCase(),
      className: '',
      href: '',
      value: '',
      style: {},
      children: [],
      get textContent(): string {
        return ownText + el.children.map(textOf).join('');
      },
      set textContent(v: string) {
        ownText = String(v);
        el.children = [];
      },
      get innerHTML(): string {
        return '';
      },
      set innerHTML(v: string) {
        htmlWrites.push(String(v));
      },
      appendChild: (c: Child) => (el.children.push(c), c),
      append: (...cs: Child[]) => void el.children.push(...cs),
      insertAdjacentHTML: (_where: string, html: string) => void htmlWrites.push(html),
      addEventListener: (type: string, fn: () => unknown) => {
        (listeners[type] ??= []).push(fn);
      },
      click: () => (listeners.click ?? []).map((fn) => fn()),
      querySelector: () => null,
      querySelectorAll: () => [],
    };
    created.push(el);
    return el;
  };
  return { element, created, htmlWrites };
}

async function loadScript(reply: unknown, consent = true) {
  const page = fakePage();
  const fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => reply }));
  const window: Record<string, unknown> = { addEventListener: () => {} };
  const stored = new Map<string, string>(consent ? [['ferni_cookies', 'accepted']] : []);
  const onReady: Array<() => unknown> = [];
  const document = {
    readyState: 'loading',
    referrer: '',
    addEventListener: (type: string, fn: () => unknown) => {
      if (type === 'DOMContentLoaded') onReady.push(fn);
    },
    createElement: page.element,
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    body: { appendChild: (c: unknown) => c },
    head: { appendChild: (c: unknown) => c },
  };
  const context = vm.createContext({
    window,
    document,
    localStorage: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => void stored.set(key, String(value)),
      removeItem: (key: string) => void stored.delete(key),
    },
    fetch,
    console: { log: () => {}, warn: () => {}, error: () => {} },
    setTimeout,
    clearTimeout,
  });
  vm.runInContext(SCRIPT, context);
  // The page finishes loading: init runs, as it does for a visitor.
  await Promise.all(onReady.map((fn) => fn()));
  const api = window.FerniAI as {
    faq: { askQuestion: (input: unknown, out: unknown) => Promise<void> };
    personas: { askPersona: (id: string, input: unknown, out: unknown) => Promise<void> };
    state: () => { visitorId: string | null };
  };
  return { ...page, api, fetch };
}

function byTag(all: FakeElement[], tag: string): FakeElement[] {
  return all.filter((el) => el.tagName === tag);
}

describe('ai-powered-landing.js shows server answers as text (#3694)', () => {
  it('shows an FAQ answer and related questions with markup as text only', async () => {
    const page = await loadScript({
      answer: INJECTED,
      relatedQuestions: [`<b>${INJECTED}</b>`],
      confidence: 0.9,
    });
    const input = page.element('input');
    input.value = 'what is ferni';
    const out = page.element('div');

    await page.api.faq.askQuestion(input, out);

    expect(page.api.state().visitorId).toMatch(/^fv_/);
    expect(page.fetch).toHaveBeenCalledTimes(1);
    expect(page.htmlWrites.filter((html) => html.includes('<img'))).toEqual([]);
    expect(page.htmlWrites.filter((html) => html.includes('<b>'))).toEqual([]);
    expect(out.textContent).toContain(INJECTED);
    expect(byTag(page.created, 'P').map((p) => p.textContent)).toContain(INJECTED);
    expect(byTag(page.created, 'BUTTON').map((b) => b.textContent)).toEqual([`<b>${INJECTED}</b>`]);
  });

  it('keeps the low-confidence disclaimer as a link to the app', async () => {
    const page = await loadScript({ answer: 'Maybe.', relatedQuestions: [], confidence: 0.3 });
    const input = page.element('input');
    input.value = 'is it open on sundays';
    const out = page.element('div');

    await page.api.faq.askQuestion(input, out);

    const links = byTag(page.created, 'A');
    expect(links.map((a) => [a.href, a.textContent])).toEqual([
      ['https://app.ferni.ai', 'Ask me directly in the app'],
    ]);
    expect(out.textContent).toContain('Not sure about this one?');
  });

  it('asks a related question when its button is clicked', async () => {
    const page = await loadScript({
      answer: 'Yes.',
      relatedQuestions: ['Can I cancel anytime?'],
      confidence: 0.9,
    });
    const input = page.element('input');
    input.value = 'how much is it';
    const out = page.element('div');

    await page.api.faq.askQuestion(input, out);
    const [button] = byTag(page.created, 'BUTTON');
    button?.click();
    await vi.waitFor(() => expect(page.fetch).toHaveBeenCalledTimes(2));

    expect(input.value).toBe('Can I cancel anytime?');
    const bodies = page.fetch.mock.calls.map((call) => {
      const init = (call as unknown[])[1] as { body: string };
      return (JSON.parse(init.body) as { question: string }).question;
    });
    expect(bodies).toEqual(['how much is it', 'Can I cancel anytime?']);
  });

  it("shows a team card's persona reply and traits holding markup as text", async () => {
    const page = await loadScript({ response: INJECTED, traits: [`<i>${INJECTED}</i>`] });
    const input = page.element('input');
    input.value = 'hi maya';
    const out = page.element('div');

    await page.api.personas.askPersona('maya', input, out);

    expect(page.htmlWrites.filter((html) => html.includes('<img'))).toEqual([]);
    expect(out.textContent).toContain(`"${INJECTED}"`);
    expect(byTag(page.created, 'SPAN').map((s) => s.textContent)).toEqual([`<i>${INJECTED}</i>`]);
  });

  it('without cookie consent: the offline answer, no server call, no model text', async () => {
    const reply = { answer: INJECTED, relatedQuestions: [], confidence: 0.9 };
    const page = await loadScript(reply, false);
    const input = page.element('input');
    input.value = 'what is ferni';
    const out = page.element('div');

    await page.api.faq.askQuestion(input, out);

    expect(page.api.state().visitorId).toBeNull();
    expect(page.fetch).not.toHaveBeenCalled();
    expect(page.htmlWrites.filter((html) => html.includes(INJECTED))).toEqual([]);
    expect(out.textContent).not.toContain(INJECTED);
    const shown = [...page.htmlWrites, out.textContent].join('\n');
    expect(shown).toContain('Great question! You can call 1 (888) 598-3952 anytime');
  });
});
