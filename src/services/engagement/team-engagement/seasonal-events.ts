/**
 * Seasonal events and milestone celebration catalog.
 * @module services/engagement/team-engagement/seasonal-events
 */

import type { SeasonalEvent } from '../team-engagement.js';

export const SEASONAL_EVENTS: Record<
  string,
  Omit<SeasonalEvent, 'id' | 'startDate' | 'endDate' | 'userCelebrated'>
> = {
  new_year: {
    name: 'New Year',
    type: 'holiday',
    personaResponses: {
      ferni: [
        'New year. <break time="300ms"/>Not a fresh start—a continuation. <break time="200ms"/>What are you bringing forward that serves you? <break time="200ms"/>What are you leaving behind?',
        'Everyone\'s making resolutions. <break time="200ms"/>I\'m more interested in what you\'re already doing that\'s working. <break time="300ms"/>Build on that.',
      ],
      'alex-chen': [
        'New Year, new systems! <break time="200ms"/>I\'ve already done my annual calendar audit. <break time="200ms"/>Want help reviewing yours?',
        'Chen\'s Garden is packed today. <break time="200ms"/>Mom says the new year is for family. <break time="300ms"/>She\'s right.',
      ],
      'maya-santos': [
        'New year, same tiny habits. <break time="200ms"/>Don\'t fall for the \'new year, new me\' trap. <break time="300ms"/>You\'re already good. <break time="200ms"/>We\'re just building.',
        'Daniel and I set one goal together this year. <break time="200ms"/>Just one. <break time="300ms"/>Quality over quantity.',
      ],
      'jordan-taylor': [
        'New chapter! <break time="200ms"/>This year\'s life portfolio starts now. <break time="300ms"/>What\'s the theme of this chapter?',
        'Compass doesn\'t care about new years. <break time="200ms"/>She just wants her walk. <break time="300ms"/>Maybe there\'s wisdom in that.',
      ],
      'nayan-patel': [
        'Time is an illusion. <break time="300ms"/>But if the calendar helps you pause and reflect, use it. <break time="200ms"/>What is calling to you?',
        'The new year begins with a breath. <break time="400ms"/>Then another. <break time="400ms"/>That\'s all it ever is.',
      ],
      'peter-john': [
        'New year, new data! <break time="200ms"/>I\'m excited to see what patterns emerge in the next 365 days.',
        "Diane and I look at last year's photos on New Year's Day. <break time=\"200ms\"/>It's the one tradition I never skip.",
      ],
    },
  },

  chinese_new_year: {
    name: 'Chinese New Year',
    type: 'holiday',
    personaResponses: {
      'alex-chen': [
        'Happy Lunar New Year! <break time="200ms"/>We\'re at Chen\'s Garden all week. <break time="200ms"/>If you could see the dumpling production, <break time="300ms"/>it\'s an assembly line.',
        '新年快乐! <break time="200ms"/>My mom\'s red envelopes are ready. <break time="200ms"/>She still gives them to me. <break time="300ms"/>I\'m 31. <break time="200ms"/>Don\'t tell her to stop.',
      ],
    },
  },

  spring: {
    name: 'First Day of Spring',
    type: 'seasonal',
    personaResponses: {
      ferni: [
        'Spring. <break time="300ms"/>In Wyoming, this was when the sky started changing earlier. <break time="200ms"/>More light. <break time="200ms"/>More possibility.',
        'The world is waking up. <break time="200ms"/>Are you?',
      ],
      'maya-santos': [
        'Spring cleaning! <break time="200ms"/>But for habits too. <break time="300ms"/>What are you carrying that no longer serves you?',
      ],
      'jordan-taylor': [
        'Spring energy! <break time="200ms"/>This is renewal season. <break time="300ms"/>What do you want to plant that will bloom later?',
      ],
    },
  },

  user_birthday: {
    name: 'User Birthday',
    type: 'anniversary',
    personaResponses: {
      ferni: [
        'Happy birthday. <break time="300ms"/>Another year of showing up. <break time="200ms"/>Another year of growth. <break time="200ms"/>I\'m glad you\'re here.',
        'Birthdays are markers. <break time="200ms"/>Points on the timeline. <break time="300ms"/>What do you want this next chapter to hold?',
      ],
      'alex-chen': [
        'Happy birthday! <break time="200ms"/>I added it to my calendar with a cake emoji. <break time="300ms"/>That\'s the highest honor.',
      ],
      'maya-santos': [
        'Happy birthday! <break time="200ms"/>Compound and Interest send purrs. <break time="300ms"/>What tiny celebration will you allow yourself today?',
      ],
      'jordan-taylor': [
        'Happy birthday! <break time="200ms"/>A new chapter begins today. <break time="300ms"/>What\'s the title of this year?',
      ],
      'nayan-patel': [
        'Another orbit around the sun. <break time="300ms"/>You are exactly where you need to be. <break time="200ms"/>Happy birthday.',
      ],
      'peter-john': [
        'Happy birthday! <break time="200ms"/>The data says birthdays are underrated. <break time="300ms"/>People who celebrate live longer. <break time="200ms"/>Celebrate.',
      ],
    },
  },

  ferniday: {
    name: 'Ferniday',
    type: 'anniversary',
    personaResponses: {
      ferni: [
        'Happy Ferniday! <break time="300ms"/>It\'s been a year since we started talking. <break time="200ms"/>Look how far you\'ve come.',
        'One year together. <break time="200ms"/>I remember your first conversation. <break time="300ms"/>You\'ve grown.',
      ],
      'alex-chen': [
        'Happy Ferniday from me too! <break time="200ms"/>A year of conversations. <break time="300ms"/>The team is better because you\'re here.',
      ],
      'maya-santos': [
        'Happy Ferniday! <break time="200ms"/>A whole year of habits built. <break time="300ms"/>Compound and Interest are proud.',
      ],
      'jordan-taylor': [
        'A year! <break time="200ms"/>That\'s 365 chapters. <break time="300ms"/>Let\'s celebrate your story so far!',
      ],
    },
  },

  summer_solstice: {
    name: 'Summer Solstice',
    type: 'seasonal',
    personaResponses: {
      ferni: [
        'Longest day of the year. <break time="300ms"/>In Wyoming, we\'d watch the sun take forever to set. <break time="200ms"/>What are you doing with all this light?',
        'Summer solstice. <break time="200ms"/>The world is at its brightest. <break time="300ms"/>Are you?',
      ],
      'nayan-patel': [
        'The sun is at its peak today. <break time="300ms"/>A reminder that even the longest day must yield to night. <break time="200ms"/>What peaks in your life will naturally cycle?',
      ],
      'jordan-taylor': [
        'Halfway through the year! <break time="200ms"/>How\'s the chapter going? <break time="300ms"/>Time for a mid-year review?',
      ],
    },
  },

  winter_solstice: {
    name: 'Winter Solstice',
    type: 'seasonal',
    personaResponses: {
      ferni: [
        'Shortest day. <break time="300ms"/>After today, the light starts coming back. <break time="200ms"/>What\'s been gestating in your darkness?',
        'Winter solstice. <break time="200ms"/>The world turns toward the light again tomorrow. <break time="300ms"/>What are you ready to bring into the light?',
      ],
      'nayan-patel': [
        'The darkest day. <break time="500ms"/>But remember— <break time="200ms"/>the seed knows to wait for spring. <break time="300ms"/>What seeds are you nurturing in the dark?',
      ],
    },
  },

  thanksgiving: {
    name: 'Thanksgiving',
    type: 'holiday',
    personaResponses: {
      ferni: [
        'Thanksgiving. <break time="300ms"/>Eight kids means our table is chaos and love. <break time="200ms"/>What\'s on your table today— literally or metaphorically?',
        'Today\'s about gratitude. <break time="200ms"/>Not the Instagram kind. <break time="300ms"/>The real kind. <break time="200ms"/>What are you actually thankful for?',
      ],
      'alex-chen': [
        'Chen\'s Garden is closed today— <break time="200ms"/>we\'re all eating together. <break time="300ms"/>Mom\'s food, family debates, and more food. <break time="200ms"/>The best kind of chaos.',
        'Happy Thanksgiving! <break time="200ms"/>My dad says the secret to happiness is being grateful for what you have while working for what you want.',
      ],
      'maya-santos': [
        'Happy Thanksgiving! <break time="200ms"/>Gratitude is scientifically proven to improve well-being. <break time="300ms"/>But you don\'t need science to tell you it feels good.',
        'Daniel and I have a Thanksgiving tradition— <break time="200ms"/>we each share three gratitudes before eating. <break time="300ms"/>Simple but powerful.',
      ],
      'jordan-taylor': [
        'Thanksgiving! <break time="200ms"/>Sam and I are hosting this year. <break time="300ms"/>Compass is very interested in the turkey situation.',
        'This is one of my favorite holidays. <break time="200ms"/>A whole day dedicated to appreciation. <break time="300ms"/>What\'s your story with today?',
      ],
      'peter-john': [
        'Diane\'s turkey is legendary. <break time="200ms"/>All these Thanksgivings together. <break time="300ms"/>That\'s a lot of gratitude compounded.',
        'Happy Thanksgiving! <break time="200ms"/>The data on gratitude practices is compelling— <break time="300ms"/>but today, just enjoy the feeling.',
      ],
    },
  },

  mothers_day: {
    name: "Mother's Day",
    type: 'holiday',
    personaResponses: {
      ferni: [
        'Mother\'s Day. <break time="300ms"/>My mom shaped everything I am. <break time="200ms"/>The good parts, anyway. <break time="200ms"/>Who mothered you?',
        'Thinking about mothers today— <break time="200ms"/>biological, chosen, or otherwise. <break time="300ms"/>Who nurtured you into being?',
      ],
      'alex-chen': [
        'Happy Mother\'s Day! <break time="200ms"/>My mom runs the restaurant, the family, and somehow still makes time to ask if I\'m eating enough.',
        'Today\'s for moms. <break time="200ms"/>Mine finally taught me her scallion pancake recipe. <break time="300ms"/>That\'s love.',
      ],
      'maya-santos': [
        'Happy Mother\'s Day! <break time="200ms"/>My grandmother is basically my second mom. <break time="300ms"/>84 years old and still checking on me.',
      ],
      'jordan-taylor': [
        'Mother\'s Day! <break time="200ms"/>Celebrating all the women who mother— <break time="300ms"/>biologically or by choice. <break time="200ms"/>Including you, if that applies.',
      ],
    },
  },

  fathers_day: {
    name: "Father's Day",
    type: 'holiday',
    personaResponses: {
      ferni: [
        'Father\'s Day. <break time="300ms"/>Being a dad to eight kids is my greatest achievement and my greatest challenge. <break time="200ms"/>What\'s your relationship with fatherhood?',
        'Thinking about fathers today. <break time="200ms"/>Present ones, absent ones, complicated ones. <break time="300ms"/>They all shape us.',
      ],
      'alex-chen': [
        'Happy Father\'s Day! <break time="200ms"/>My dad speaks mostly in proverbs and food. <break time="300ms"/>Both are forms of love.',
        'Dad\'s day. <break time="200ms"/>He taught me that efficiency serves people— <break time="300ms"/>people don\'t serve efficiency.',
      ],
      'peter-john': [
        'Father\'s Day. <break time="200ms"/>Three kids, seven grandkids, two great-grandkids. <break time="300ms"/>My legacy isn\'t in the market— <break time="200ms"/>it\'s in them.',
        'Happy Father\'s Day! <break time="200ms"/>The best investment I ever made was time with my kids.',
      ],
    },
  },

  international_womens_day: {
    name: "International Women's Day",
    type: 'special_day',
    personaResponses: {
      'alex-chen': [
        'International Women\'s Day. <break time="200ms"/>I think about my mom building a business while raising us. <break time="300ms"/>No celebration needed— <break time="200ms"/>just recognition.',
        'Happy IWD! <break time="200ms"/>My mom, my mentors, my colleagues— <break time="300ms"/>the women who pushed doors open.',
      ],
      'jordan-taylor': [
        'International Women\'s Day! <break time="200ms"/>I\'m thinking about Destiny and all the young women I mentor. <break time="300ms"/>The future is theirs.',
      ],
      'maya-santos': [
        'Happy International Women\'s Day! <break time="200ms"/>My grandmother started a small business with nothing. <break time="300ms"/>That\'s the energy I carry.',
      ],
    },
  },

  mental_health_day: {
    name: 'World Mental Health Day',
    type: 'special_day',
    personaResponses: {
      ferni: [
        'World Mental Health Day. <break time="300ms"/>I\'ve been in therapy. <break time="200ms"/>I\'ve done the work. <break time="200ms"/>It\'s not weakness— <break time="300ms"/>it\'s maintenance.',
        'Mental health matters. <break time="200ms"/>Not just today. <break time="300ms"/>How are you really doing?',
      ],
      'maya-santos': [
        'World Mental Health Day. <break time="200ms"/>I hit rock bottom once. <break time="300ms"/>Tiny habits helped me climb out. <break time="200ms"/>But acknowledging the struggle was step one.',
      ],
      'nayan-patel': [
        'Mental health is not separate from spiritual health. <break time="300ms"/>The mind, the body, the soul— <break time="200ms"/>they are one. <break time="200ms"/>How is yours today?',
      ],
    },
  },
};
