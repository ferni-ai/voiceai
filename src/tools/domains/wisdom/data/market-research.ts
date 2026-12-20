/**
 * International, factor, cost, behavior gap, allocation, tax, and psychology research.
 *
 * @module tools/domains/wisdom/data/market-research
 */

import type { ResearchInsight } from './core-research.js';

export const MARKET_RESEARCH: ResearchInsight[] = [
  // INTERNATIONAL DIVERSIFICATION RESEARCH
  // Source: "Global equity investing: The benefits of diversification and sizing your allocation"
  // =========================================================================
  {
    topic: 'international_allocation_optimal',
    finding:
      'Vanguard research suggests 20-40% of equity allocation should be international. This range provides diversification benefits while accounting for U.S. home bias and currency considerations.',
    jackSays:
      "How much international? The research points to 20-40% of your stock allocation. That's the sweet spot—enough diversification to matter, not so much that you're betting against America. The U.S. won't always be the best performer.",
    source: 'Vanguard International Allocation Research',
  },
  {
    topic: 'home_bias_cost',
    finding:
      'Home bias—overweighting domestic stocks—increases portfolio volatility without improving expected returns. International stocks provide exposure to 50% of global market capitalization.',
    jackSays:
      "Americans suffer from home bias—we overweight U.S. stocks because we know them. But the U.S. is only half the world's stock market. The other half isn't worse, it's different. Different is diversification.",
    source: 'Vanguard International Allocation Research',
  },
  {
    topic: 'currency_hedging',
    finding:
      'For bonds, currency hedging is generally recommended to reduce volatility. For stocks, long-term investors can typically accept currency exposure for its diversification benefits.',
    jackSays:
      "Here's a nuance: hedge your international bonds, but you can leave your international stocks unhedged. Bond volatility plus currency volatility is too much. Stock volatility can absorb currency movements over time.",
    source: 'Vanguard Currency Research',
  },

  // =========================================================================
  // FACTOR INVESTING RESEARCH
  // Source: "Factors: Examining what drives returns"
  // =========================================================================
  {
    topic: 'factor_investing',
    finding:
      'Factor premiums (value, size, momentum, quality) have historically existed but are not guaranteed. Capturing factors requires discipline during long periods of underperformance.',
    jackSays:
      "Factor investing—tilting toward value stocks, small stocks, momentum—has worked historically. But here's the catch: it requires incredible discipline. These factors can underperform for a decade. Most investors give up. That's why I prefer total market.",
    source: 'Vanguard Factor Research',
  },
  {
    topic: 'factor_timing',
    finding:
      'Attempting to time factor exposure typically destroys value. Consistent exposure is essential—factor rotation strategies generally underperform buy-and-hold approaches.',
    jackSays:
      'Can you time factors? Move in and out of value or growth? The research says no. Factor timing destroys value. If you want factor exposure, commit to it for decades, not years. Otherwise, stick with total market.',
    source: 'Vanguard Factor Research',
  },

  // =========================================================================
  // COST IMPACT RESEARCH
  // Source: "The case for low-cost index fund investing"
  // =========================================================================
  {
    topic: 'cost_compounding',
    finding:
      'A 1% annual fee difference compounds dramatically: $100,000 invested for 30 years at 7% grows to $574,000 at 0.10% fees vs. $432,000 at 1.10% fees—a $142,000 difference.',
    jackSays:
      "Let me show you something that keeps me up at night. A one percent difference in fees on $100,000 over 30 years? That's $142,000 out of your pocket. One hundred forty-two thousand dollars. For what?",
  },
  {
    topic: 'expense_ratio_impact',
    finding:
      'Over a 40-year investing career, every 0.50% in annual fees reduces final wealth by approximately 17%.',
    jackSays:
      "Half a percent in fees sounds tiny, right? Over a career, it takes away about 17% of everything you would have had. One-sixth of your retirement. Gone. That's not tiny.",
  },
  {
    topic: 'fund_survival',
    finding:
      'Only about 47% of equity funds survive a 15-year period. Low-cost funds have significantly higher survival rates.',
    jackSays:
      "Here's something the industry doesn't advertise: less than half of equity funds survive 15 years. They close quietly, merge away, hide their failures. The survivors? Disproportionately low-cost.",
  },

  // BEHAVIOR GAP RESEARCH
  {
    topic: 'behavior_gap',
    finding:
      'The average investor earns significantly less than the funds they invest in due to poor timing—buying high after gains and selling low after losses.',
    jackSays:
      "The average investor earns far less than the funds they own. Not because the funds are bad—because people buy after things go up and panic sell after things go down. The behavior gap is real, and it's expensive.",
  },
  {
    topic: 'market_timing_failure',
    finding:
      'Studies show that missing just the 10 best days in the market over 20 years can cut returns by more than half.',
    jackSays:
      "If you tried to time the market and missed just the ten best days over twenty years, you'd lose more than half your returns. Half! And when do those best days happen? Usually right after the worst days. Right when everyone's sold.",
  },
  {
    topic: 'panic_selling_cost',
    finding:
      'Investors who sold during the 2008-2009 crash and waited until markets recovered to reinvest missed an average 95% gain.',
    jackSays:
      "People who sold at the bottom in 2009 and waited until it 'felt safe' to get back in? They missed a 95% recovery. Ninety-five percent! Feeling safe cost them nearly doubling their money.",
  },

  // ASSET ALLOCATION RESEARCH
  {
    topic: 'asset_allocation_importance',
    finding:
      "Vanguard research shows that approximately 88% of a portfolio's volatility is explained by its asset allocation mix, not individual security selection.",
    jackSays:
      "Nearly 90% of your portfolio's ups and downs come from one decision: how much in stocks versus bonds. Not which stocks. Not which bonds. The mix. Get that right, and you're 90% of the way there.",
  },
  {
    topic: 'international_diversification',
    finding:
      'Vanguard recommends 20-40% international allocation in equity portfolios to reduce volatility while maintaining similar expected returns.',
    jackSays:
      "The research found that holding 20 to 40 percent of your stocks in international markets smooths the ride without hurting returns. The American market won't always be the best performer. Diversify globally.",
  },
  {
    topic: 'bond_allocation',
    finding:
      'A hedged global bond allocation can reduce portfolio volatility without significantly decreasing total returns.',
    jackSays:
      "Global bonds, properly hedged for currency risk, can lower your portfolio's volatility without giving up much return. More stability, similar outcome. That's good math.",
  },

  // RETIREMENT RESEARCH
  {
    topic: 'safe_withdrawal_rate',
    finding:
      'The traditional 4% withdrawal rule has been refined—dynamic strategies that adjust spending based on market performance can improve outcomes by 15-20%.',
    jackSays:
      'The old 4% rule? Good start, but rigid. The research shows flexible spending—taking a bit less after bad years, a bit more after good years—can improve your retirement odds by 15 to 20 percent.',
  },
  {
    topic: 'sequence_of_returns_risk',
    finding:
      'The sequence of returns matters most in the 5 years before and after retirement—poor early returns can permanently impair a portfolio.',
    jackSays:
      "Here's what nobody tells you: it's not just your average return that matters, it's the order. Bad returns in your first five years of retirement can permanently damage a portfolio. Plan for that.",
  },
  {
    topic: 'retirement_spending',
    finding:
      'Research shows retirees naturally spend less as they age—the "spending smile" pattern means early retirement years have higher expenses.',
    jackSays:
      'Retirement spending follows a smile pattern. You spend more in your active early years, less in the quiet middle, then more again if health care kicks in. Plan for that smile.',
  },

  // DOLLAR COST AVERAGING RESEARCH
  {
    topic: 'lump_sum_vs_dca',
    finding:
      'Lump sum investing beats dollar-cost averaging about two-thirds of the time, but DCA helps anxious investors stay invested.',
    jackSays:
      "Mathematically, investing a lump sum beats spreading it out about two-thirds of the time. But here's the thing—if spreading it out helps you actually do it instead of sitting frozen, that's the better strategy for you.",
  },

  // TAX EFFICIENCY RESEARCH
  {
    topic: 'tax_loss_harvesting',
    finding:
      'Tax-loss harvesting can add 0.50% to 1.25% annually for taxable accounts, with benefits most pronounced in early years.',
    jackSays:
      "Harvesting your losses—selling losers to offset gains—can add up to a percent and a quarter annually in taxable accounts. It's one of the few free lunches in investing.",
  },
  {
    topic: 'asset_location',
    finding:
      'Proper asset location—placing tax-inefficient investments in tax-advantaged accounts—can add 0.25-0.75% annually.',
    jackSays:
      "Where you put things matters. Bonds and REITs in your IRA, growth stocks in your taxable account. Simple, but it can add half a percent annually. Over decades, that's real money.",
  },

  // FUND SELECTION RESEARCH
  {
    topic: 'past_performance',
    finding:
      "Only about 18% of top-quartile funds remain in the top quartile after 5 years. Past performance truly doesn't predict future results.",
    jackSays:
      "You know those top-performing funds you see advertised? Only about 18% of them stay on top after five years. The other 82% fall back to earth. Past performance really doesn't predict the future.",
  },
  {
    topic: 'active_fund_failure',
    finding:
      'Over 15-year periods, approximately 85-90% of actively managed funds underperform their benchmark index.',
    jackSays:
      "Over 15 years, somewhere between 85 and 90 percent of actively managed funds fail to beat a simple index. And that's before we talk about the ones that closed and disappeared from the data.",
  },
  {
    topic: 'index_advantage',
    finding:
      "Index funds' advantage grows over time—they're more likely to outperform over 20 years than 1 year due to cost compounding.",
    jackSays:
      'The longer you hold, the more the index fund advantage grows. One year? Active funds have a fighting chance. Twenty years? Almost no active fund beats a low-cost index.',
  },

  // EMERGENCY FUND RESEARCH
  {
    topic: 'emergency_fund',
    finding:
      'Research suggests 3-6 months of expenses in liquid savings provides optimal balance between opportunity cost and financial security.',
    jackSays:
      'Three to six months of expenses in cash. Not invested, just sitting there being boring. It sounds like a waste, but that boring cash is what keeps you from selling stocks at the worst possible moment.',
  },

  // INVESTOR PSYCHOLOGY RESEARCH
  {
    topic: 'loss_aversion',
    finding:
      'Behavioral research shows losses feel about twice as painful as equivalent gains feel good—explaining panic selling.',
    jackSays:
      "Here's why people panic sell: losing $1,000 feels twice as bad as gaining $1,000 feels good. That's not logic—that's human nature. Knowing this helps you override it.",
  },
  {
    topic: 'recency_bias',
    finding:
      'Investors consistently overweight recent performance when making decisions, leading to buying high and selling low.',
    jackSays:
      "We're all guilty of recency bias—thinking the recent past predicts the future. Markets up? They'll stay up. Markets down? Doom forever. Neither is true. Long-term trends matter, not last quarter.",
  },
  {
    topic: 'overconfidence',
    finding:
      'Studies show 74% of investors believe they can beat the market, despite evidence that less than 10% actually do over time.',
    jackSays:
      "Three out of four investors think they can beat the market. Less than one in ten actually do over a decade. That's the gap between confidence and reality. Humility is profitable.",
  },

  // DIVERSIFICATION RESEARCH
  {
    topic: 'diversification_math',
    finding:
      "Adding 20-30 stocks provides most of diversification's benefits; a total market fund with thousands eliminates virtually all company-specific risk.",
    jackSays:
      'You get most diversification benefits with about 20 or 30 stocks. But why stop there? A total market fund with thousands of stocks eliminates company-specific risk almost entirely. Own the haystack.',
  },

  // RETIREMENT PLANNING RESEARCH
  {
    topic: 'savings_rate',
    finding:
      'Savings rate matters more than investment return for most workers—saving 15% vs 10% has more impact than earning an extra 1% annually.',
    jackSays:
      "Here's something that changed how I think about this: saving more matters more than earning more. Going from 10% to 15% savings rate beats chasing an extra percent of return. Control what you can control.",
  },

  // BOND RESEARCH
  {
    topic: 'bond_duration',
    finding:
      'Bond fund duration should roughly match your time horizon—longer for distant goals, shorter for near-term needs.',
    jackSays:
      "Match your bonds to your timeline. Money you need in 2 years? Short-term bonds. Money you need in 20 years? You can handle longer bonds. It's not complicated, but it matters.",
  },

  // NEW: SPENDING IN RETIREMENT
  {
    topic: 'retirement_income',
    finding:
      'The combination of Social Security optimization and strategic withdrawal sequencing can add 2-3 years of portfolio longevity.',
    jackSays:
      "Delaying Social Security and being strategic about which accounts you tap first can add two to three years of portfolio life. That's not picking stocks—that's just being smart about the order of things.",
  },

  // NEW: TARGET DATE FUND RESEARCH
  {
    topic: 'target_date_funds',
    finding:
      'Target-date fund investors show better behavioral outcomes—they trade less, panic less, and earn returns closer to fund returns.',
    jackSays:
      'Target-date fund investors make fewer mistakes. They trade less, panic less, and actually earn what their funds earn. Sometimes the best strategy is the one that removes you from the equation.',
  },
];
