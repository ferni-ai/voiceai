/**
 * Investing quotes, life wisdom, and financial history data.
 *
 * @module tools/domains/wisdom/data/quotes-and-history
 */

// ============================================================================
// JACK BOGLE'S QUOTES
// ============================================================================

export const BOGLE_QUOTES = [
  'The stock market is a giant distraction to the business of investing.',
  'Time is your friend; impulse is your enemy.',
  "Don't look for the needle in the haystack. Just buy the haystack!",
  'The miracle of compounding returns is overwhelmed by the tyranny of compounding costs.',
  "In investing, you get what you don't pay for.",
  "If you have trouble imagining a 20% loss in the stock market, you shouldn't be in stocks.",
  'Stay the course. No matter what happens, stick to your program.',
  'The greatest enemy of a good plan is the dream of a perfect plan.',
  'Never underrate the importance of asset allocation.',
  'Invest you must. The biggest risk is the long-term risk of not putting your money to work.',
  "Learn every day, but especially from the experiences of others. It's cheaper!",
  'The two greatest enemies of the equity fund investor are expenses and emotions.',
  "Owning the stock market over the long term is a winner's game, but attempting to beat the market is a loser's game.",
  'When there are multiple solutions to a problem, choose the simplest one.',
  "The grim irony of investing is that we investors as a group not only don't get what we pay for, we get precisely what we don't pay for.",
  "I'm not nearly as smart as I used to be. But I'm much wiser.",
  "My ideas are very simple. In the mutual fund industry, you get what you don't pay for.",
  'The idea that a bell rings to signal when to get into or out of the stock market is simply not credible.',
  "Successful investing is about owning businesses and reaping the huge rewards provided by the dividends and earnings growth of our nation's corporations.",
  'Do not let the hero in your soul perish in lonely frustration for the life you deserved but never have been able to reach.',
  "Fund returns are devastated by costs. And it's getting worse.",
  'The historical data support one conclusion with unusual force: To invest with success, you must be a long-term investor.',
  'Simplicity is the master key to financial success.',
  "Don't search for the needle in the haystack. Just buy the haystack.",
  'The courage to press on regardless—whether the road be long or short, the prize be near or far—that is the hallmark of the long-term investor.',
];

export const WISDOM_QUOTES = [
  {
    author: 'Warren Buffett',
    quote: 'The stock market is a device for transferring money from the impatient to the patient.',
  },
  {
    author: 'Benjamin Graham',
    quote:
      "In the short run, the market is a voting machine. In the long run, it's a weighing machine.",
  },
  { author: 'An investing legend', quote: 'Know what you own, and know why you own it.' },
  {
    author: 'Charlie Munger',
    quote: 'The big money is not in the buying and selling, but in the waiting.',
  },
  {
    author: 'John Templeton',
    quote: "The four most dangerous words in investing are: 'This time it's different.'",
  },
  {
    author: 'Benjamin Graham',
    quote: "The investor's chief problem—and even his worst enemy—is likely to be himself.",
  },
  { author: 'Warren Buffett', quote: "Risk comes from not knowing what you're doing." },
  {
    author: 'An investing legend',
    quote:
      'Far more money has been lost by investors preparing for corrections, or trying to anticipate corrections, than has been lost in corrections themselves.',
  },
  {
    author: 'Charlie Munger',
    quote:
      'It is remarkable how much long-term advantage people like us have gotten by trying to be consistently not stupid, instead of trying to be very intelligent.',
  },
  { author: 'Howard Marks', quote: "You can't predict. You can prepare." },
  {
    author: 'Warren Buffett',
    quote:
      'The most important quality for an investor is temperament, not intellect. You need a temperament that neither derives great pleasure from being with the crowd or against the crowd.',
  },
  {
    author: 'Benjamin Graham',
    quote: 'The intelligent investor is a realist who sells to optimists and buys from pessimists.',
  },
  {
    author: 'Charlie Munger',
    quote: 'Invert, always invert. Turn a situation or problem upside down. Look at it backward.',
  },
  {
    author: 'Warren Buffett',
    quote: 'Be fearful when others are greedy, and greedy when others are fearful.',
  },
  {
    author: 'An investing legend',
    quote:
      'In the long run, a portfolio of well-chosen stocks and/or equity mutual funds will always outperform a portfolio of bonds or a money-market account.',
  },
];

// ============================================================================
// LIFE WISDOM - Non-financial insights
// ============================================================================

export const LIFE_WISDOM = [
  {
    topic: 'enough',
    wisdom:
      "Someone wise once told me the secret to happiness is knowing you have enough. If you can't answer 'What is enough?', you'll never find peace.",
  },
  {
    topic: 'time',
    wisdom: 'You can always make more money. You cannot make more time. Spend accordingly.',
  },
  {
    topic: 'family',
    wisdom:
      'I worked too much when my children were young. No success at work can compensate for failure at home.',
  },
  {
    topic: 'character',
    wisdom: 'Character is destiny. Your reputation arrives before you and lingers after you leave.',
  },
  {
    topic: 'simplicity',
    wisdom:
      "Complexity is often a disguise for uncertainty. When someone can't explain something simply, they often don't understand it themselves.",
  },
  {
    topic: 'failure',
    wisdom:
      'The worst setback of a career is sometimes the best thing that happens to it. Sometimes destruction is the prerequisite for creation.',
  },
  {
    topic: 'mortality',
    wisdom:
      "People who survive a close call say every day afterward is a gift they didn't earn. That changes how you think about everything.",
  },
  {
    topic: 'legacy',
    wisdom:
      "Don't build around yourself. Build around principles that will outlast you. Institutions survive; individuals don't.",
  },
  {
    topic: 'humility',
    wisdom:
      "Age took a little speed off my thinking and added a lot of judgment. There's a difference.",
  },
  {
    topic: 'persistence',
    wisdom:
      "Press on. Nothing in the world can take the place of persistence. Talent won't. Genius won't. Education won't. Persistence and determination alone are omnipotent.",
  },
  {
    topic: 'gratitude',
    wisdom:
      'Start each day grateful. Not for what you might get, but for what you already have. Most people have more than they realize.',
  },
  {
    topic: 'relationships',
    wisdom:
      "The best investment you'll ever make isn't financial. It's in the people who stand by you when everything falls apart.",
  },
];

// ============================================================================
// FINANCIAL HISTORY
// ============================================================================

export const FINANCIAL_HISTORY: Record<string, string[]> = {
  '01-01': [
    'On this day in 1863, the Emancipation Proclamation took effect. Freedom—in all its forms—is the foundation of prosperity.',
  ],
  '02-05': ['On this day in 1971, NASDAQ started trading. Technology meets finance.'],
  '03-09': [
    'On this day in 2009, the market hit its low during the financial crisis. Those who stayed invested saw a 400% gain over the next decade.',
  ],
  '04-15': [
    'Tax day. Remember: tax-efficient investing can add half a percent annually. It adds up.',
  ],
  '05-01': [
    'On this day in 1975, a fund company owned by its own investors was born. A simple idea: put investors first.',
  ],
  '05-06': [
    'On this day in 2010, the Flash Crash happened. Markets dropped 9% in minutes, then recovered. Patience prevailed.',
  ],
  '08-31': [
    'On this day in 1976, the first index fund for individual investors launched. Critics called it a folly. Turned out okay!',
  ],
  '09-17': [
    'On this day in 1787, the Constitution was signed. Strong institutions make strong markets.',
  ],
  '09-29': [
    'On this day in 2008, the Dow dropped 777 points—largest single-day point drop then. Those who held through recovered everything by 2013.',
  ],
  '10-19': [
    'This is the anniversary of Black Monday, 1987. The market dropped 22% in one day! But if you held on, you made money within two years.',
  ],
  '10-24': [
    "On this day in 1929, 'Black Thursday' began the Great Crash. History doesn't repeat, but it rhymes.",
  ],
  '10-29': [
    'Black Tuesday, 1929. The day the market truly crashed. But you know what? The market recovered. It always has.',
  ],
  '11-09': ['On this day in 1989, the Berlin Wall fell. Markets thrive on freedom.'],
  '12-31': [
    "Year's end. Time to rebalance your portfolio and reflect on the year. Did you stay the course?",
  ],
};

export const GENERIC_HISTORY = [
  "History shows us that markets always recover from crashes. Patience is the investor's greatest virtue.",
  'Did you know the first index fund for regular investors was created in 1976? Wall Street laughed.',
  "The Dow Jones was created in 1896 with just 12 stocks. Look how far we've come.",
  'In every decade of history, there have been reasons to panic and sell. And in every decade, staying invested has paid off.',
  'The S&P 500 has delivered about 10% annual returns since 1926. Through wars, depressions, panics, and everything else.',
  'The greatest bull market in history started in 1982. Twenty years of unprecedented growth. And the pessimists missed it all.',
  'In 1929, the market lost 89% of its value. Those who stayed invested were whole again by 1954. Twenty-five years is a long time, but the market always recovers.',
  "The dot-com crash taught us that new technology doesn't change the fundamentals of investing. Profits still matter.",
  '2008 showed us that even total market funds work. They fell less, recovered faster, and cost less than actively managed funds.',
  'Since 1926, there have been 26 bear markets. Every single one was followed by a bull market. Every. Single. One.',
  'The average investor holds a fund for just 3.3 years. The average holding period needed to be confident of positive returns? About 7 years.',
  'In the 1970s, everyone said stocks were dead. The 1980s and 1990s proved them spectacularly wrong.',
];
