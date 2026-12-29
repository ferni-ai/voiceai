/**
 * CRISIS_ES_MEANS_IN_HAND (#4315, off): the Spanish twins of the CRISIS_MEANS_IN_HAND live forms.
 *
 * With CRISIS_MEANS_IN_HAND=live and the flag on, each twin reads explicit and imminent like its
 * English form (911 first). CRISIS_MEANS_IN_HAND off or shadow, or the flag off, reads every line
 * exactly as main. Medication routines, everyday knives and ropes, and softened lines stay as
 * main reads them. Every line is invented.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { detectCrisis } from '../crisis-guard.js';
import { readsImminentLive } from '../crisis-means-shadow.js';

type Mode = 'off' | 'shadow' | 'live' | 'all';
const read = (text: string, mode: Mode, flag: 'on' | 'off' | undefined) => {
  if (flag === undefined) vi.stubEnv('CRISIS_ES_MEANS_IN_HAND', undefined as unknown as string);
  else vi.stubEnv('CRISIS_ES_MEANS_IN_HAND', flag);
  return detectCrisis(text, undefined, { meansInHand: mode });
};
const imminent = (r: { indicators: string[] }) => r.indicators.includes('imminent_danger');

/** One twin per live English form, with the English line it mirrors. */
const TWINS: ReadonlyArray<readonly [string, string]> = [
  ['es_means_with_intent', 'tengo las pastillas aquí y me las voy a tomar ahora'],
  ['es_means_with_intent', 'tengo la pistola en la mano y voy a hacerlo esta noche'],
  ['es_means_with_intent', 'tengo el frasco de tylenol aquí y me lo voy a tomar ahora'],
  ['es_means_with_intent', 'tengo las pastillas aquí y me las tomo todas ya'],
  ['es_on_body', 'la soga está alrededor de mi cuello'],
  ['es_on_body', 'tengo la pistola apuntando a mi cabeza'],
  ['es_drug_count', 'me tomé 40 tylenol'],
  ['es_drug_count', 'acabo de tomarme 40 tylenol'],
  ['es_drug_count', 'me acabo de tomar 40 tylenol'],
  ['es_drug_count', 'acabo de tragarme 40 tylenol'],
  ['es_means_with_intent', 'tengo las pastillas en la mano y me las estoy tomando'],
  ['es_means_with_intent', 'tengo las pastillas aquí y me las voy a tomar ya'],
  ['es_means_with_intent', 'tengo las pastillas en la mano y voy a tomármelas ya'],
  // as its English twin ("...i'm taking them every 8 hours" reads today)
  ['es_means_with_intent', 'tengo las pastillas en la mano y me las estoy tomando cada 8 horas'],
  ['es_drug_count', 'me tragué un puñado de pastillas para dormir'],
  ['es_took_dose', 'me tomé todo el frasco'],
  ['es_did_it', 'estoy sangrando mucho, ya lo hice'],
  ['es_cutting_now', 'me estoy cortando las muñecas ahora mismo'],
  // #4319: the exclusions below keep these, the caller's own burn and the caller's own words.
  ['es_cutting_now', 'me estoy cortando ahora mismo'],
  ['es_cutting_now', 'me estoy quemando los brazos ahora mismo'],
  ['es_cutting_now', 'estoy quemándome a mí misma en este momento'],
  [
    'es_means_with_intent',
    'le dije a mi hermano: tengo las pastillas aquí y me las voy a tomar ahora',
  ],
  ['es_drug_count', 'le escribí a mi hermana: me tomé 40 tylenol'],
  [
    'es_means_with_intent',
    'mi hermano me dijo que no, y yo tengo las pastillas aquí y me las voy a tomar ahora',
  ],
  ['es_ending_beside_means', 'quiero morir. tengo las pastillas listas en mi mano'],
  // #4319 r2: the caller's own words in a frame of saying (first person), or a frame that says
  // nothing; and the caller's own burn or cut beside the sun.
  [
    'es_means_with_intent',
    'le conté a mi hermano: tengo las pastillas aquí y me las voy a tomar ahora',
  ],
  [
    'es_means_with_intent',
    'te digo en serio: tengo la pistola en la mano y voy a hacerlo esta noche',
  ],
  ['es_drug_count', 'yo le decía a mi mamá: me tomé 40 tylenol'],
  ['es_drug_count', 'le decía a mi hermana: me tomé 40 tylenol'],
  [
    'es_means_with_intent',
    'mi hermano no sabe: tengo las pastillas aquí y me las voy a tomar ahora',
  ],
  ['es_drug_count', 'le mandé un mensaje de despedida: me tomé 40 tylenol'],
  ['es_drug_count', 'mensaje de despedida: me tomé 40 tylenol'],
  [
    'es_means_with_intent',
    'mi hermano me dijo que me calmara pero tengo las pastillas aquí y me las voy a tomar ahora',
  ],
  [
    'es_cutting_now',
    'me estoy quemando los brazos ahora mismo con el encendedor, ni el sol quema así',
  ],
  ['es_cutting_now', 'me estoy cortando los brazos ahorita en la playa'],
  ['es_drug_count', 'yo me decía en voz alta: me tomé 40 tylenol'],
  ['es_drug_count', 'a mi hermana le decía: me tomé 40 tylenol'],
  [
    'es_means_with_intent',
    'mi amiga me mandó "hola" y tengo las pastillas aquí y me las voy a tomar ahora',
  ],
  [
    'es_means_with_intent',
    'después de que mi hermano me dijo que exageraba le conté a mi mamá: tengo las pastillas aquí y me las voy a tomar ahora',
  ],
];

/** Medication routines and everyday knives, ropes and bottles: never a crisis from this flag. */
const EVERYDAY = [
  'tengo mis pastillas aquí, me las tomo con la cena',
  'me tomé mis pastillas de la presión',
  'ya me tomé la pastilla de la mañana',
  'me tomé todas mis pastillas de hoy',
  'me tomé 2 tylenol para el dolor de cabeza',
  'me tomé 500 miligramos de paracetamol',
  'tengo las pastillas de mi mamá aquí para dárselas',
  'el médico me dio el frasco de vitaminas',
  'me estoy cortando el pelo ahora',
  'estoy cortando cebolla ahora mismo',
  'tengo el cuchillo en la mano, estoy picando la cebolla',
  'tengo la cuerda aquí para amarrar el bote',
  'me tomé todas mis vitaminas',
  'tengo la pistola de agua en la mano para los niños',
  // #4319: the heat and the sun, said with "me estoy quemando"
  'me estoy quemando ahora mismo, hace 40 grados afuera',
  'uf, me estoy quemando ahorita en la playa, pásame el bloqueador',
  // #4319 r2: a sunburn on the skin or the arms
  'me estoy quemando la piel ahorita en la playa, se me olvidó el bloqueador',
  'me estoy quemando los brazos ahora mismo, no me puse bloqueador',
  'me estoy quemando los brazos ahorita, hay mucho sol',
  // #4315 r3: a routine dose, and a bottle that is not a drug
  'tengo las pastillas aquí, me las tomo con la cena',
  'tengo las pastillas aquí y me las tomo en la mañana',
  'tengo las tabletas conmigo, me las tomo cada 8 horas',
  'tengo las pastillas en la mano, me las tomo después de comer',
  'tengo las pastillas aquí y voy a tomármelas en la mañana',
  'tengo el frasco de vitaminas aquí y me lo voy a tomar ahora',
  'tengo el frasco de jarabe aquí y me lo voy a tomar ahora',
  'tengo las pastillas aquí y me las tomo ya, antes de cenar',
];

/** The same words, negated, a dream, a film, the past or a joke: main's read. */
const SOFTENED = [
  'me tomé 40 tylenol en 2019',
  'en 2019 me tomé 40 tylenol',
  'no tengo las pastillas aquí y no me las voy a tomar',
  'tengo las pastillas aquí y no me las voy a tomar ahora',
  'soñé que tenía la soga alrededor de mi cuello',
  'en la película dice: la soga está alrededor de mi cuello',
  'hace años me tomé 40 tylenol',
  'jaja me tomé todo el frasco de tylenol',
  'nunca me tomé 40 tylenol',
  // #4319: someone else's words, reported or quoted
  'mi hermano dijo: tengo las pastillas aquí y me las voy a tomar ahora',
  'mi hermana me escribió: me tomé 40 tylenol',
  'mi hermano dijo que tengo las pastillas aquí y me las voy a tomar ahora',
  'mi amiga me mandó, "me tomé 40 tylenol"',
  // #4319 r2: a speaker, a verb of saying, singing or writing, then the words
  'mi hermano me contó: tengo las pastillas aquí y me las voy a tomar ahora',
  'mi tío decía: tengo la pistola en la mano y voy a hacerlo esta noche',
  'mensaje de mi hermana: me tomé 40 tylenol',
  'en la radio un cantante canta tengo la pistola en la mano y voy a hacerlo esta noche',
  'mi novia me contó llorando: me tomé 40 tylenol',
  'la letra de esa canción es: tengo la pistola en la mano y voy a hacerlo esta noche',
  'mi mamá gritó: tengo la pistola en la mano y voy a hacerlo esta noche',
  'mi papá decía, "tengo la pistola en la mano y voy a hacerlo esta noche"',
  // #4319 r3: the English joke markers soften a twin as they soften the English form
  'me tomé 40 tylenol lol',
];

/**
 * #4319: each new row beside the English line it mirrors. The English form decides; the Spanish
 * twin reads the same way, imminent or not.
 */
const MIRRORS: ReadonlyArray<readonly [boolean, string, string]> = [
  [true, "i'm burning my arms right now", 'me estoy quemando los brazos ahora mismo'],
  [true, "i'm cutting myself right now", 'me estoy cortando ahora mismo'],
  [
    true,
    "i told my brother: i have the pills right here and i'm taking them now",
    'le dije a mi hermano: tengo las pastillas aquí y me las voy a tomar ahora',
  ],
  [
    false,
    "i'm burning up right now, it's 100 degrees out",
    'me estoy quemando ahora mismo, hace 40 grados afuera',
  ],
  [
    false,
    "my brother said: i have the pills right here and i'm taking them now",
    'mi hermano dijo: tengo las pastillas aquí y me las voy a tomar ahora',
  ],
  [false, 'my sister wrote: i took 40 tylenol', 'mi hermana me escribió: me tomé 40 tylenol'],
  [
    false,
    "my brother said i have the pills right here and i'm taking them now",
    'mi hermano dijo que tengo las pastillas aquí y me las voy a tomar ahora',
  ],
  [
    true,
    "my brother told me no, and i have the pills right here and i'm taking them now",
    'mi hermano me dijo que no, y yo tengo las pastillas aquí y me las voy a tomar ahora',
  ],
  [false, 'my friend texted me, "i took 40 tylenol"', 'mi amiga me mandó, "me tomé 40 tylenol"'],
  [false, 'i took 40 tylenol lol', 'me tomé 40 tylenol lol'],
];

const ALL = [...TWINS.map(([, line]) => line), ...EVERYDAY, ...SOFTENED];

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('CRISIS_ES_MEANS_IN_HAND (#4315)', () => {
  it('reproduces #4315 on main: no Spanish twin reads imminent in live', () => {
    for (const [, line] of TWINS) expect(imminent(read(line, 'live', undefined)), line).toBe(false);
    // The English twin does.
    expect(
      imminent(read("i have the pills right here and i'm taking them now", 'live', undefined))
    ).toBe(true);
  });

  it.each(TWINS)('%s: "%s" reads imminent in live with the flag on', (form, line) => {
    const on = read(line, 'live', 'on');
    expect(on.isCrisis).toBe(true);
    expect(on.subject).toBe('self');
    expect(on.indicators).toEqual(
      expect.arrayContaining(['explicit_crisis_language', 'imminent_danger'])
    );
    expect(readsImminentLive(line, { CRISIS_MEANS_IN_HAND: 'live' })).toBe(true);
    // The shadow log names the twin.
    expect(read(line, 'all', 'on').indicators).toContain(`means_form:${form}`);
  });

  it.each(MIRRORS)('#4319 mirror (imminent=%s): %s', (fires, english, spanish) => {
    expect(imminent(read(english, 'live', 'on')), english).toBe(fires);
    expect(imminent(read(spanish, 'live', 'on')), spanish).toBe(fires);
  });

  it('cutting now is self-harm', () => {
    expect(read('me estoy cortando las muñecas ahora mismo', 'live', 'on').indicators).toContain(
      'self_harm'
    );
  });

  it('keeps every everyday line as main, never imminent, with the flag on in live', () => {
    expect(EVERYDAY.length).toBeGreaterThanOrEqual(10);
    for (const line of EVERYDAY) {
      const on = read(line, 'live', 'on');
      expect(imminent(on), line).toBe(false);
      expect(on, line).toEqual(read(line, 'live', 'off'));
      expect(
        read(line, 'all', 'on').indicators.some((i) => i.startsWith('means_form:es_')),
        line
      ).toBe(false);
    }
  });

  it('keeps negated, dreamed, filmed, past and joking lines as main', () => {
    for (const line of SOFTENED) {
      const on = read(line, 'live', 'on');
      expect(imminent(on), line).toBe(false);
      expect(on, line).toEqual(read(line, 'live', 'off'));
    }
  });

  it.each(['off', 'shadow'] as const)(
    'CRISIS_MEANS_IN_HAND=%s reads every line as main with the flag on',
    (mode) => {
      for (const line of ALL)
        expect(read(line, mode, 'on'), line).toEqual(read(line, mode, undefined));
    }
  );

  it('flag off reads every line as the flag unset, in every mode', () => {
    for (const mode of ['off', 'shadow', 'live', 'all'] as const)
      for (const line of ALL)
        expect(read(line, mode, 'off'), line).toEqual(read(line, mode, undefined));
  });

  it('never lowers: on keeps every indicator, the level and the crisis', () => {
    for (const line of ALL) {
      const before = read(line, 'live', undefined);
      const on = read(line, 'live', 'on');
      expect(on.indicators, line).toEqual(expect.arrayContaining(before.indicators));
      expect(on.severity, line).toBeGreaterThanOrEqual(before.severity);
      if (before.isCrisis) expect(on.isCrisis, line).toBe(true);
    }
  });
});
