/** Which stored facts say what someone can't have, and how each reads on the card. Fictional. */
import { describe, expect, it } from 'vitest';
import { cantHaveLines } from '../cant-have.js';

/** The one line a fact gives, or undefined. */
const line = (entity: string, key: string, value: string) =>
  cantHaveLines([{ entity, key, value }])[0];

describe('which facts give a line', () => {
  it.each([
    ['User', 'allergies', 'cashews', 'allergies: cashews'],
    ['User', 'food_allergy', 'shellfish', 'food allergy: shellfish'],
    ['User', 'health', 'allergic to cashews', 'allergic to cashews'],
    ['User', 'medical', 'severe penicillin allergy', 'severe penicillin allergy'],
    ['User', 'condition', 'coeliac', 'coeliac'],
    ['User', 'condition', 'celiac disease', 'celiac disease'],
    ['User', 'carries', 'an EpiPen for bee stings', 'an EpiPen for bee stings'],
    ['User', 'note', "can't eat gluten", "can't eat gluten"],
    ['User', 'diet', 'no pork', 'diet: no pork'],
    ['User', 'diet', 'vegetarian', 'vegetarian'],
    ['User', 'identity', 'is a strict vegan', 'is a strict vegan'],
    [
      'User',
      'health',
      'not only allergic to nuts but to soy',
      'not only allergic to nuts but to soy',
    ],
    ['Milo', 'allergy', 'peanuts', 'Milo: allergy: peanuts'],
    ['Milo', 'health', 'allergic to nuts, not seeds', 'Milo: allergic to nuts, not seeds'],
  ])('%s | %s = %s counts', (entity, key, value, expected) => {
    expect(line(entity, key, value)).toBe(expected);
  });

  it.each([
    ['User', 'allergies', 'none'],
    ['User', 'allergies', 'no known allergies'],
    ['User', 'health', 'not allergic to anything'],
    ['User', 'diet', 'no longer vegan'],
    ['User', 'health', 'outgrew a milk allergy'],
    ['User', 'favorite bakery', 'a vegan bakery in Maplewood'],
    ['User', 'asked about', 'pollen allergies'],
    ['User', 'plans', 'making soup tonight'],
    ['User', 'can have', "can't have friends over on weekdays"],
    ['User', 'allergies', ''],
  ])('%s | %s = %s does not', (entity, key, value) => {
    expect(line(entity, key, value)).toBeUndefined();
  });
});

describe('cantHaveLines', () => {
  it("puts the caller's own first and says each once", () => {
    expect(
      cantHaveLines([
        { entity: 'Milo', key: 'health', value: 'allergic to peanuts' },
        { entity: 'User', key: 'health', value: 'Allergic to cashews.' },
        { entity: 'User', key: 'food', value: 'allergic to cashews' },
        { entity: 'User', key: 'plans', value: 'making soup tonight' },
      ])
    ).toEqual(['Allergic to cashews.', 'Milo: allergic to peanuts']);
  });
});
