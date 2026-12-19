/**
 * Legacy fallback information & finance tools (weather, news, market data).
 *
 * @module agents/shared/tool-executors/legacy/info-and-finance
 */

import { createLogger } from '../../../../utils/safe-logger.js';
import type { ToolExecutionContext } from '../types.js';
import { handled, type LegacyDispatchResult } from './shared-helpers.js';

const log = createLogger({ module: 'LegacyFallbackExecutor' });

const SUSPICIOUS_CITY_PATTERNS = [
  /^current$/i,
  /^unknown$/i,
  /^private$/i,
  /^reserved$/i,
  /^\d+\.\d+\.\d+\.\d+$/,
  /^localhost$/i,
  /^null$/i,
];

async function resolveWeatherLocation(
  initialLocation: string,
  ctx: ToolExecutionContext
): Promise<string | null> {
  let location = initialLocation;

  if (location !== 'current' && location !== '' && location) {
    return location;
  }

  if (ctx?.userLocation?.city) {
    const cityLower = ctx.userLocation.city.toLowerCase().trim();
    const isSuspicious = SUSPICIOUS_CITY_PATTERNS.some((pattern) => pattern.test(cityLower));
    if (isSuspicious) {
      log.warn(
        {
          trace: 'E2E_WEATHER_SUSPICIOUS_CITY',
          city: ctx.userLocation.city,
          region: ctx.userLocation.regionCode,
          userId: ctx.userId,
        },
        `🔍 E2E TRACE [WEATHER] ⚠️ SUSPICIOUS CITY detected: "${ctx.userLocation.city}" - ignoring IP geolocation`
      );
    } else {
      location = ctx.userLocation.regionCode
        ? `${ctx.userLocation.city}, ${ctx.userLocation.regionCode}`
        : ctx.userLocation.city;
      log.info(
        { trace: 'E2E_WEATHER_LOCATION', source: 'IP_DETECTED', location, userId: ctx.userId },
        `🔍 E2E TRACE [WEATHER] Using IP-detected: "${location}"`
      );
    }
  }

  if ((location === 'current' || !location) && ctx?.userId) {
    try {
      const { getUserLocationPreference } =
        await import('../../../../tools/domains/information/location-preference.js');
      const savedLocation = getUserLocationPreference(ctx.userId);
      if (savedLocation) {
        location = savedLocation;
        log.info(
          {
            trace: 'E2E_WEATHER_LOCATION',
            source: 'SAVED_PREFERENCE',
            location,
            userId: ctx.userId,
          },
          `🔍 E2E TRACE [WEATHER] Using saved preference: "${location}"`
        );
      }
    } catch {
      // Location preference module may not exist yet
    }
  }

  if (location === 'current' || !location) {
    log.warn(
      { trace: 'E2E_WEATHER_NO_LOCATION', location, userId: ctx?.userId },
      '🔍 E2E TRACE [WEATHER] ⚠️ NO LOCATION AVAILABLE - asking user'
    );
    return null;
  }

  return location;
}

async function getWeather(
  args: Record<string, unknown>,
  ctx: ToolExecutionContext
): Promise<string> {
  const { getCurrentWeather, getWeatherForecast } =
    await import('../../../../tools/domains/information/weather.js');
  const initialLocation = (args.location as string) || 'current';
  const type = (args.type as string) || 'current';

  log.info(
    {
      trace: 'E2E_WEATHER_ENTRY',
      argsLocation: args.location,
      initialLocation,
      hasUserLocation: !!ctx?.userLocation,
      userLocationCity: ctx?.userLocation?.city,
      userLocationRegion: ctx?.userLocation?.regionCode,
      userId: ctx?.userId,
    },
    `🔍 E2E TRACE [WEATHER] Entry: location="${initialLocation}", userLocation.city="${ctx?.userLocation?.city || 'NONE'}"`
  );

  const location = await resolveWeatherLocation(initialLocation, ctx);
  if (!location) {
    return "I'd love to check the weather for you! What city are you in?";
  }

  log.info(
    { trace: 'E2E_WEATHER_FETCH', location, type },
    `🔍 E2E TRACE [WEATHER] Fetching weather for: "${location}"`
  );

  try {
    const result =
      type === 'forecast'
        ? await getWeatherForecast(location, 5)
        : await getCurrentWeather(location);
    log.info(
      {
        trace: 'E2E_WEATHER_SUCCESS',
        location,
        type,
        resultLength: result.length,
        resultPreview: result.slice(0, 150),
      },
      `🔍 E2E TRACE [WEATHER] ✅ Success: "${result.slice(0, 80)}..."`
    );
    return result;
  } catch (weatherErr) {
    log.error(
      {
        trace: 'E2E_WEATHER_FAILED',
        location,
        type,
        error: String(weatherErr),
        stack: (weatherErr as Error)?.stack?.slice(0, 300),
      },
      `🔍 E2E TRACE [WEATHER] ❌ Failed: ${String(weatherErr).slice(0, 100)}`
    );
    return `I'm having trouble getting weather data for ${location} right now. Could you try asking again in a moment?`;
  }
}

export async function handleLegacyInfoFinanceTool(
  fnLower: string,
  args: Record<string, unknown>,
  ctx: ToolExecutionContext
): Promise<LegacyDispatchResult> {
  if (fnLower === 'getweather') return handled(await getWeather(args, ctx));

  if (fnLower === 'getappleweather') {
    const { location, includeforecast } = args as { location?: string; includeforecast?: boolean };
    log.info({ location, includeforecast }, '🌤️ Apple Weather');
    return handled(await getWeather({ location: location || 'current' }, ctx));
  }

  if (fnLower === 'searchnews' || fnLower === 'getnews') {
    const { getFinancialNews, getStockNews, getGeneralNews, getTechNews } =
      await import('../../../../tools/domains/information/news.js');
    const topic = (args.topic as string)?.toLowerCase() || 'general';
    const query = args.query as string;
    const category = args.category as string;
    log.info({ topic, query, category }, '📰 News search requested');
    if (topic === 'tech' || topic === 'technology') return handled(await getTechNews());
    if (topic === 'financial' || topic === 'finance' || topic === 'market' || topic === 'markets') {
      const newsCategory = (category as 'general' | 'forex' | 'crypto' | 'merger') || 'general';
      return handled(await getFinancialNews(newsCategory));
    }
    if (topic === 'stock' && query) return handled(await getStockNews(query.toUpperCase()));
    return handled(await getGeneralNews());
  }

  if (fnLower === 'getfinancialsnews' || fnLower === 'getfinancialnews') {
    const { getFinancialNews } = await import('../../../../tools/domains/information/news.js');
    const category = (args.category as 'general' | 'forex' | 'crypto' | 'merger') || 'general';
    log.info({ category }, '📰 Financial news requested');
    return handled(await getFinancialNews(category));
  }

  if (fnLower === 'gettechnews') {
    const { getTechNews } = await import('../../../../tools/domains/information/news.js');
    log.info({}, '📰 Tech news requested');
    return handled(await getTechNews());
  }

  if (fnLower === 'getstocknews') {
    const { getStockNews } = await import('../../../../tools/domains/information/news.js');
    const symbol = args.symbol as string;
    if (!symbol) return handled('Please specify a stock symbol (e.g., AAPL, TSLA).');
    log.info({ symbol }, '📰 Stock news requested');
    return handled(await getStockNews(symbol.toUpperCase()));
  }

  if (fnLower === 'getmarketsummary' || fnLower === 'getmarketoverview') {
    const { getMarketOverview } = await import('../../../../tools/domains/finance/market-data.js');
    log.info({}, '📈 Market summary requested');
    return handled(await getMarketOverview());
  }

  if (fnLower === 'getstockquote' || fnLower === 'getstockprice') {
    const { getStockQuote } = await import('../../../../tools/domains/finance/market-data.js');
    const symbol = args.symbol as string;
    if (!symbol) return handled('Please specify a stock symbol (e.g., AAPL, VTI, SPY).');
    log.info({ symbol }, '📈 Stock quote requested');
    return handled(await getStockQuote(symbol));
  }

  return null;
}
