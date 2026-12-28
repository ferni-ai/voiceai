/**
 * Market Quant Calculations & Report Formatters
 *
 * Technical indicators (RSI, SMA, EMA, MACD, Bollinger Bands), risk metrics
 * (Beta, Sharpe Ratio, annualized volatility, max drawdown, 95% VaR), Yahoo
 * Finance historical price fetcher, and human-readable speech/text formatters.
 *
 * @module tools/domains/research/quant/market-math
 */

import { withRateLimit } from '../../../rate-limiter.js';

/** Calculate RSI (Relative Strength Index). RSI > 70 = overbought, RSI < 30 = oversold. */
function calculateRSI(prices: number[], period = 14): number {
  if (prices.length < period + 1) return 50;

  let gains = 0;
  let losses = 0;

  for (let i = 1; i <= period; i++) {
    const change = prices[i] - prices[i - 1];
    if (change > 0) gains += change;
    else losses -= change;
  }

  const avgGain = gains / period;
  const avgLoss = losses / period;

  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

/** Calculate Simple Moving Average. */
function calculateSMA(prices: number[], period: number): number {
  if (prices.length < period) return prices[prices.length - 1];
  const slice = prices.slice(0, period);
  return slice.reduce((sum, p) => sum + p, 0) / period;
}

/** Calculate Exponential Moving Average. */
function calculateEMA(prices: number[], period: number): number {
  if (prices.length < period) return prices[prices.length - 1];
  const multiplier = 2 / (period + 1);
  let ema = prices[prices.length - 1];

  for (let i = prices.length - 2; i >= 0; i--) {
    ema = (prices[i] - ema) * multiplier + ema;
  }
  return ema;
}

/** Calculate MACD (Moving Average Convergence Divergence). */
function calculateMACD(prices: number[]): { macd: number; signal: number; histogram: number } {
  const ema12 = calculateEMA(prices, 12);
  const ema26 = calculateEMA(prices, 26);
  const macd = ema12 - ema26;
  const signal = macd * 0.2 + ((prices[0] - prices[8]) * 0.8) / 8;
  const histogram = macd - signal;

  return { macd, signal, histogram };
}

/** Calculate Bollinger Bands. */
function calculateBollingerBands(
  prices: number[],
  period = 20
): { upper: number; middle: number; lower: number; percentB: number } {
  const sma = calculateSMA(prices, period);
  const slice = prices.slice(0, Math.min(period, prices.length));

  const squaredDiffs = slice.map((p) => Math.pow(p - sma, 2));
  const variance = squaredDiffs.reduce((sum, d) => sum + d, 0) / slice.length;
  const stdDev = Math.sqrt(variance);

  const upper = sma + 2 * stdDev;
  const lower = sma - 2 * stdDev;
  const currentPrice = prices[0];
  const percentB = (currentPrice - lower) / (upper - lower);

  return { upper, middle: sma, lower, percentB };
}

/** Fetch historical closing prices (most recent first) from Yahoo Finance. */
export async function fetchHistoricalPrices(symbol: string, days = 100): Promise<number[]> {
  return withRateLimit(
    'yahoo-finance',
    async () => {
      const period2 = Math.floor(Date.now() / 1000);
      const period1 = period2 - days * 24 * 60 * 60;

      const response = await fetch(
        `https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?period1=${period1}&period2=${period2}&interval=1d`,
        {
          headers: { 'User-Agent': 'Mozilla/5.0' },
          signal: AbortSignal.timeout(10000),
        }
      );

      if (!response.ok) return [];

      const data = (await response.json()) as {
        chart?: {
          result?: Array<{
            indicators?: {
              quote?: Array<{ close?: (number | null)[] }>;
            };
          }>;
        };
      };

      const closes = data?.chart?.result?.[0]?.indicators?.quote?.[0]?.close;
      if (!closes) return [];

      return closes.filter((c): c is number => c !== null).reverse();
    },
    []
  );
}

/** Calculate annualized volatility, beta, Sharpe ratio, max drawdown, and 95% VaR. */
function calculateRiskMetrics(
  prices: number[],
  benchmarkPrices: number[]
): {
  volatility: number;
  beta: number;
  sharpeRatio: number;
  maxDrawdown: number;
  var95: number;
} {
  if (prices.length < 20) {
    return { volatility: 0, beta: 1, sharpeRatio: 0, maxDrawdown: 0, var95: 0 };
  }

  const returns: number[] = [];
  for (let i = 0; i < prices.length - 1; i++) {
    returns.push((prices[i] - prices[i + 1]) / prices[i + 1]);
  }

  const benchmarkReturns: number[] = [];
  for (let i = 0; i < benchmarkPrices.length - 1 && i < returns.length; i++) {
    benchmarkReturns.push((benchmarkPrices[i] - benchmarkPrices[i + 1]) / benchmarkPrices[i + 1]);
  }

  const avgReturn = returns.reduce((sum, r) => sum + r, 0) / returns.length;
  const variance = returns.reduce((sum, r) => sum + Math.pow(r - avgReturn, 2), 0) / returns.length;
  const dailyVol = Math.sqrt(variance);
  const volatility = dailyVol * Math.sqrt(252) * 100;

  const avgBenchmark = benchmarkReturns.reduce((sum, r) => sum + r, 0) / benchmarkReturns.length;
  let covariance = 0;
  let benchmarkVariance = 0;
  for (let i = 0; i < Math.min(returns.length, benchmarkReturns.length); i++) {
    covariance += (returns[i] - avgReturn) * (benchmarkReturns[i] - avgBenchmark);
    benchmarkVariance += Math.pow(benchmarkReturns[i] - avgBenchmark, 2);
  }
  const beta = benchmarkVariance > 0 ? covariance / benchmarkVariance : 1;

  const annualizedReturn = avgReturn * 252;
  const riskFreeRate = 0.05;
  const sharpeRatio = volatility > 0 ? (annualizedReturn - riskFreeRate) / (volatility / 100) : 0;

  let peak = prices[prices.length - 1];
  let maxDrawdown = 0;
  for (const price of prices) {
    if (price > peak) peak = price;
    const drawdown = (peak - price) / peak;
    if (drawdown > maxDrawdown) maxDrawdown = drawdown;
  }

  const sortedReturns = [...returns].sort((a, b) => a - b);
  const var95Index = Math.floor(returns.length * 0.05);
  const var95 = Math.abs(sortedReturns[var95Index] || 0) * 100;

  return {
    volatility: Math.round(volatility * 10) / 10,
    beta: Math.round(beta * 100) / 100,
    sharpeRatio: Math.round(sharpeRatio * 100) / 100,
    maxDrawdown: Math.round(maxDrawdown * 1000) / 10,
    var95: Math.round(var95 * 10) / 10,
  };
}

export function formatTechnicalIndicatorsReport(
  symbol: string,
  prices: number[],
  indicators: readonly string[]
): string {
  const showAll = indicators.includes('all');
  const results: string[] = [`Technical Analysis for ${symbol.toUpperCase()}:`];

  if (showAll || indicators.includes('rsi')) {
    const rsi = calculateRSI(prices);
    const rsiSignal =
      rsi > 70
        ? 'OVERBOUGHT - might be due for a pullback'
        : rsi < 30
          ? 'OVERSOLD - could be a buying opportunity'
          : 'NEUTRAL';
    results.push(`• RSI (14-day): ${rsi.toFixed(1)} - ${rsiSignal}`);
  }

  if (showAll || indicators.includes('macd')) {
    const macd = calculateMACD(prices);
    const macdSignal =
      macd.histogram > 0 ? 'BULLISH momentum' : macd.histogram < 0 ? 'BEARISH momentum' : 'NEUTRAL';
    results.push(
      `• MACD: ${macd.macd.toFixed(2)} (Signal: ${macd.signal.toFixed(2)}) - ${macdSignal}`
    );
  }

  if (showAll || indicators.includes('sma')) {
    const sma20 = calculateSMA(prices, 20);
    const sma50 = calculateSMA(prices, 50);
    const currentPrice = prices[0];
    const trend =
      currentPrice > sma20 && sma20 > sma50
        ? 'UPTREND'
        : currentPrice < sma20 && sma20 < sma50
          ? 'DOWNTREND'
          : 'SIDEWAYS';
    results.push(
      `• Moving Averages: 20-day $${sma20.toFixed(2)}, 50-day $${sma50.toFixed(2)} - ${trend}`
    );
  }

  if (showAll || indicators.includes('bollinger')) {
    const bb = calculateBollingerBands(prices);
    const bbSignal =
      bb.percentB > 1
        ? 'ABOVE upper band - extended'
        : bb.percentB < 0
          ? 'BELOW lower band - oversold'
          : 'WITHIN bands';
    results.push(
      `• Bollinger Bands: $${bb.lower.toFixed(2)} - $${bb.upper.toFixed(2)} - ${bbSignal}`
    );
  }

  results.push(
    '\nRemember: Technical analysis is just one piece of the puzzle. Always consider the fundamentals too!'
  );
  return results.join('\n');
}

export async function buildRiskAnalysisReport(symbols: string[]): Promise<string> {
  const benchmarkPrices = await fetchHistoricalPrices('SPY', 252);
  if (benchmarkPrices.length < 50) {
    return "I'm having trouble getting market data right now. Try again in a moment.";
  }

  const results: string[] = ['Risk Analysis:'];

  for (const symbol of symbols.slice(0, 5)) {
    const prices = await fetchHistoricalPrices(symbol.toUpperCase(), 252);
    if (prices.length < 50) {
      results.push(`\n${symbol.toUpperCase()}: Not enough historical data`);
      continue;
    }

    const metrics = calculateRiskMetrics(prices, benchmarkPrices);

    results.push(`\n${symbol.toUpperCase()}:`);
    results.push(
      `  • Beta: ${metrics.beta} ${metrics.beta > 1 ? '(more volatile than market)' : metrics.beta < 1 ? '(less volatile than market)' : '(moves with market)'}`
    );
    results.push(`  • Volatility: ${metrics.volatility}% annualized`);
    results.push(
      `  • Sharpe Ratio: ${metrics.sharpeRatio} ${metrics.sharpeRatio > 1 ? '(good risk-adjusted returns)' : metrics.sharpeRatio > 0.5 ? '(decent)' : '(poor risk-adjusted returns)'}`
    );
    results.push(`  • Max Drawdown: ${metrics.maxDrawdown}% (worst decline from peak)`);
    results.push(`  • VaR (95%): ${metrics.var95}% (could lose this much on a bad day)`);
  }

  results.push(
    "\nRemember: Past volatility doesn't predict future volatility, but it gives us a baseline!"
  );
  return results.join('\n');
}
