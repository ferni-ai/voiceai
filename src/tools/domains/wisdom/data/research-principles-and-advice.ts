/**
 * Research insights: Vanguard's investing principles, Advisor's Alpha and personalized indexing.
 *
 * @module tools/domains/wisdom/data/research-principles-and-advice
 */

import type { ResearchInsight } from './research-insight.js';

export const PRINCIPLES_AND_ADVICE_RESEARCH: ResearchInsight[] = [
  // =========================================================================
  // VANGUARD'S FOUR PRINCIPLES FOR INVESTING SUCCESS
  // Source: "Vanguard's Principles for Investing Success" whitepaper
  // =========================================================================
  {
    topic: 'four_principles',
    finding:
      "Vanguard's four timeless principles: 1) Create clear, appropriate investment goals, 2) Keep a balanced and diversified mix, 3) Minimize costs, 4) Maintain perspective and long-term discipline.",
    jackSays:
      "The whole field boils down to four principles: Have clear goals. Stay balanced and diversified. Minimize costs. Maintain discipline. That's it. Four things. Get those right, and you'll outperform most investors.",
    source: "Vanguard's Principles for Investing Success",
  },
  {
    topic: 'principle_goals',
    finding:
      'Research shows investors with written financial plans are more likely to achieve their goals. Clear goals provide the foundation for all investment decisions.',
    jackSays:
      "The first principle is goals. Not 'make money'—specific goals. 'Retire at 65 with $1.5 million.' 'Pay for college in 15 years.' Write it down. People with written plans are dramatically more likely to succeed.",
    source: "Vanguard's Principles for Investing Success",
  },
  {
    topic: 'principle_balance',
    finding:
      "Asset allocation explains approximately 88% of a portfolio's return variability over time. Diversification reduces risk without proportionally reducing expected returns.",
    jackSays:
      "Balance and diversification—the second principle—isn't about being timid. It's about mathematics. About 88% of your portfolio's behavior comes from your mix of stocks and bonds. Not which stocks. The mix.",
    source: "Vanguard's Principles for Investing Success",
  },
  {
    topic: 'principle_cost',
    finding:
      'Every dollar paid in costs is a dollar less in potential return. Over time, high-cost funds systematically underperform low-cost alternatives.',
    jackSays:
      "The third principle is cost. It's the only factor you can control with certainty. Market returns? Unpredictable. Tax laws? Change constantly. But costs? You choose those. Choose low.",
    source: "Vanguard's Principles for Investing Success",
  },
  {
    topic: 'principle_discipline',
    finding:
      'Long-term discipline prevents costly behavioral mistakes. Investors who panic and sell during downturns typically miss the recovery and underperform by significant margins.',
    jackSays:
      'The fourth principle is discipline. This is where most people fail. Not because they chose bad funds—because they panicked. They sold at the bottom. They chased the hot thing. Discipline is worth more than any strategy.',
    source: "Vanguard's Principles for Investing Success",
  },

  // =========================================================================
  // ADVISOR'S ALPHA FRAMEWORK
  // Source: "Putting a value on your value: Quantifying Vanguard Advisor's Alpha"
  // =========================================================================
  {
    topic: 'advisors_alpha_framework',
    finding:
      "Vanguard's Advisor's Alpha framework identifies seven areas where advisors add value: suitable asset allocation, cost-effective implementation, rebalancing, behavioral coaching, asset location, spending strategy, and total-return vs income investing.",
    jackSays:
      "There's a framework called Advisor's Alpha—seven specific ways good advice adds value. Asset allocation. Low costs. Rebalancing. Tax efficiency. Withdrawal strategy. And the big one? Behavioral coaching. Keeping you from your worst instincts.",
    source: "Vanguard Advisor's Alpha",
  },
  {
    topic: 'behavioral_coaching',
    finding:
      "Behavioral coaching alone can add about 1-2% annually to investor returns by helping them avoid emotional decisions during market volatility. It's typically the largest component of Advisor's Alpha.",
    jackSays:
      "Here's something fascinating from the research: just having someone to talk you off the ledge during market panics can add one to two percent to your annual returns. That's not stock picking. That's not timing. That's just... staying calm.",
    source: "Vanguard Advisor's Alpha",
  },
  {
    topic: 'advisor_value',
    finding:
      "Vanguard's Advisor's Alpha research shows good financial guidance can add about 3% in net returns over time through behavioral coaching, tax efficiency, and proper asset allocation.",
    jackSays:
      "The research found that thoughtful financial guidance—not hot stock tips, but real guidance—can add about 3% annually. Most of that comes from keeping you from doing something foolish when you're scared.",
    source: "Vanguard Advisor's Alpha",
  },
  {
    topic: 'rebalancing_value',
    finding:
      'Disciplined rebalancing can add approximately 0.35% annually and reduces portfolio risk by maintaining target allocations.',
    jackSays:
      "Rebalancing—selling what's up and buying what's down—feels wrong but works beautifully. About a third of a percent annually, and it keeps you from getting too risky when markets run hot.",
    source: "Vanguard Advisor's Alpha",
  },
  {
    topic: 'spending_strategy',
    finding:
      'A dynamic spending strategy that adjusts withdrawals based on market performance can add approximately 0.70% annually compared to rigid withdrawal rules.',
    jackSays:
      'Most people follow a rigid withdrawal rule—take 4% every year regardless. The research shows a dynamic approach—taking a bit less after bad years, a bit more after good—adds about 0.70% annually and dramatically improves retirement outcomes.',
    source: "Vanguard Advisor's Alpha",
  },
  {
    topic: 'total_return_investing',
    finding:
      'Focusing on total return rather than income-only investing can add 0.50% or more annually by avoiding concentration in high-yield securities.',
    jackSays:
      "People love dividends—I understand the psychology. But chasing yield leads to concentration and risk. Focusing on total return instead of just income can add half a percent or more annually. Don't let the tail wag the dog.",
    source: "Vanguard Advisor's Alpha",
  },

  // =========================================================================
  // DIRECT INDEXING / PERSONALIZED INDEXING
  // Source: "Personalized Indexing: A Portfolio Construction Plan"
  // =========================================================================
  {
    topic: 'direct_indexing_overview',
    finding:
      'Direct indexing (personalized indexing) allows investors to own individual stocks that track an index while enabling tax-loss harvesting, ESG customization, and concentrated position management.',
    jackSays:
      "Direct indexing is the next evolution. Instead of owning a fund, you own the individual stocks in the index. Same diversification, but now you can harvest losses, exclude companies you don't like, or work around a concentrated stock position. Powerful stuff.",
    source: 'Vanguard Personalized Indexing',
  },
  {
    topic: 'direct_indexing_tax_alpha',
    finding:
      'Direct indexing can generate 20 to over 100 basis points of after-tax alpha annually through daily tax-loss harvesting, depending on the investor situation.',
    jackSays:
      "The research on direct indexing shows it can add 20 to over 100 basis points annually after taxes—that's real money—by systematically harvesting losses every single day. For investors with significant taxable accounts, that compounds dramatically.",
    source: 'Vanguard Personalized Indexing Research',
  },
  {
    topic: 'direct_indexing_candidates',
    finding:
      'Direct indexing is most beneficial for: high-tax-bracket investors with taxable accounts over $250,000, those with concentrated stock positions, investors wanting ESG customization, and those with realized capital gains to offset.',
    jackSays:
      "Direct indexing isn't for everyone—there's a threshold. If you have a taxable account over $250,000, you're in a high tax bracket, or you have a concentrated stock position from your company, now we're talking. Below that? A simple index fund works fine.",
    source: 'Vanguard Personalized Indexing',
  },
  {
    topic: 'direct_indexing_loss_harvesting',
    finding:
      'Daily tax-loss harvesting captures more losses than periodic harvesting. The benefits are greatest in the first few years and for portfolios with higher turnover.',
    jackSays:
      "Here's what's clever about direct indexing: it harvests losses every day, not once a year. More harvesting opportunities means more tax savings. The first few years are especially powerful—you're building a bank of losses to use against future gains.",
    source: 'Vanguard Personalized Indexing Research',
  },
  {
    topic: 'direct_indexing_esg',
    finding:
      'Direct indexing allows investors to exclude specific companies or sectors based on personal values while maintaining broad market exposure and tax efficiency.',
    jackSays:
      'If you want to avoid certain companies—tobacco, weapons, whatever your conscience dictates—direct indexing lets you do that without sacrificing diversification or tax efficiency. Your values, your portfolio.',
    source: 'Vanguard Personalized Indexing',
  },
  {
    topic: 'direct_indexing_concentrated',
    finding:
      "For executives with concentrated stock positions, direct indexing can build a diversified portfolio that excludes the employer's stock, avoiding doubling up on risk while maintaining tax efficiency.",
    jackSays:
      "Got company stock? A lot of it? Direct indexing can build a diversified portfolio around it—excluding your employer's stock so you're not doubly exposed. Diversification without triggering a tax event.",
    source: 'Vanguard Personalized Indexing',
  },
];
