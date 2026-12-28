/**
 * Core tool executors: weather (live Open-Meteo), music, memory, and handoffs.
 *
 * @module cli/commands/synthetic-e2e/executors-core
 */

import type { ToolExecutor } from './types.js';

function getWeatherCondition(code: number): string {
  const conditions: Record<number, string> = {
    0: 'Clear sky',
    1: 'Mainly clear',
    2: 'Partly cloudy',
    3: 'Overcast',
    45: 'Foggy',
    48: 'Depositing rime fog',
    51: 'Light drizzle',
    53: 'Moderate drizzle',
    55: 'Dense drizzle',
    61: 'Slight rain',
    63: 'Moderate rain',
    65: 'Heavy rain',
    71: 'Slight snow',
    73: 'Moderate snow',
    75: 'Heavy snow',
    80: 'Slight rain showers',
    81: 'Moderate rain showers',
    82: 'Violent rain showers',
    95: 'Thunderstorm',
  };
  return conditions[code] || 'Unknown';
}

async function fetchWeather(location: string): Promise<Record<string, unknown>> {
  try {
    const geocodeUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(location)}&count=1`;
    const geoResponse = await fetch(geocodeUrl);
    const geoData = (await geoResponse.json()) as {
      results?: Array<{ latitude: number; longitude: number; name: string }>;
    };

    if (!geoData.results?.[0]) {
      return { error: 'Location not found', location };
    }

    const { latitude, longitude, name } = geoData.results[0];
    const weatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m`;
    const weatherResponse = await fetch(weatherUrl);
    const weatherData = (await weatherResponse.json()) as {
      current?: {
        temperature_2m: number;
        relative_humidity_2m: number;
        weather_code: number;
        wind_speed_10m: number;
      };
    };

    const { current } = weatherData;
    if (!current) {
      return { error: 'Weather data unavailable', location };
    }

    const tempF = Math.round((current.temperature_2m * 9) / 5 + 32);

    return {
      location: name,
      temperature: tempF,
      unit: 'F',
      humidity: current.relative_humidity_2m,
      windSpeed: Math.round(current.wind_speed_10m),
      condition: getWeatherCondition(current.weather_code),
      source: 'open-meteo',
    };
  } catch (error) {
    return { error: String(error), location };
  }
}

export function registerWeatherAndMusicExecutors(executors: Map<string, ToolExecutor>): void {
  executors.set('getWeather', {
    name: 'getWeather',
    execute: (args) => fetchWeather(args.location as string),
  });

  executors.set('playMusic', {
    name: 'playMusic',
    execute: (args) => {
      const query = args.query as string;
      return Promise.resolve({
        status: 'playing',
        query,
        message: `Now playing: ${query}`,
        simulated: true,
      });
    },
  });
}

export function registerMemoryExecutors(executors: Map<string, ToolExecutor>): void {
  const memoryStore: Array<{ fact: string; category: string; timestamp: string }> = [];

  executors.set('rememberAboutUser', {
    name: 'rememberAboutUser',
    execute: (args) => {
      const memory = {
        fact: args.fact as string,
        category: args.category as string,
        importance: (args.importance as string) || 'medium',
        timestamp: new Date().toISOString(),
      };
      memoryStore.push(memory);
      return Promise.resolve({
        stored: true,
        ...memory,
        totalMemories: memoryStore.length,
        simulated: true,
      });
    },
  });

  executors.set('recallFromMemory', {
    name: 'recallFromMemory',
    execute: (args) => {
      const query = ((args.query as string) || '').toLowerCase();
      const category = args.category as string;
      const matches = memoryStore.filter((m) => {
        const factMatch = m.fact.toLowerCase().includes(query);
        const categoryMatch = !category || m.category === category;
        return factMatch && categoryMatch;
      });
      return Promise.resolve({
        found: matches.length > 0,
        query,
        category: category || 'all',
        memories: matches,
        totalSearched: memoryStore.length,
        simulated: true,
      });
    },
  });

  executors.set('surfaceRelevantMemory', {
    name: 'surfaceRelevantMemory',
    execute: (args) => {
      const topic = ((args.memoryTopic as string) || '').toLowerCase();
      const matches = memoryStore.filter((m) => m.fact.toLowerCase().includes(topic));
      return Promise.resolve({
        surfaced: matches.length > 0,
        topic: args.memoryTopic,
        reason: args.reason,
        memories: matches,
        simulated: true,
      });
    },
  });

  executors.set('predictUserNeed', {
    name: 'predictUserNeed',
    execute: (args) =>
      Promise.resolve({
        predicted: true,
        context: args.context,
        prediction: args.prediction,
        confidence: (args.confidence as string | undefined) || 'medium',
        timestamp: new Date().toISOString(),
        simulated: true,
      }),
  });
}

export function registerHandoffExecutors(executors: Map<string, ToolExecutor>): void {
  const handoffs: Array<{ name: string; to: string; specialty: string }> = [
    { name: 'handoffToMaya', to: 'Maya', specialty: 'habits & finance' },
    { name: 'handoffToAlex', to: 'Alex', specialty: 'calendar & communication' },
    { name: 'handoffToPeter', to: 'Peter', specialty: 'research & analysis' },
    { name: 'handoffToJordan', to: 'Jordan', specialty: 'life planning & milestones' },
    { name: 'handoffToNayan', to: 'Nayan', specialty: 'wisdom & philosophy' },
  ];

  for (const { name, to, specialty } of handoffs) {
    executors.set(name, {
      name,
      execute: () => Promise.resolve({ handedOff: true, to, specialty, simulated: true }),
    });
  }
}
