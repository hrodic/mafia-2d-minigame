// Authoritative weather decisions shared by the headless simulation and rendering.
// Pure data/helpers only: no DOM and no presentation imports.

import { createMulberry32 } from './rng.js';

export function isDayHour(hour) {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  return h >= 8 && h <= 21;
}

export function rainChanceForHour(hour) {
  return isDayHour(hour) ? 0.25 : 0.5;
}

/** Fresh per-match weather record. `lastHour` is null until the first update. */
export function createWeatherState(seed = 1) {
  const weather = {
    seed: 0,
    lastHour: null,
    raining: false,
    rng: null,
  };
  resetWeatherState(weather, seed);
  return weather;
}

/** Reset an existing record in place so state identity survives a match reset. */
export function resetWeatherState(weather, seed = 1) {
  if (!weather) return weather;
  const normalized = (Number(seed) || 1) >>> 0;
  weather.seed = normalized;
  weather.lastHour = null;
  weather.raining = false;
  weather.rng = createMulberry32((normalized ^ 0x85ebca6b) >>> 0);
  return weather;
}

/**
 * Decide rain once per day/night period. Cheap: one RNG roll only when the
 * period flips, and no allocation on the common path.
 */
export function updateWeatherForHour(weather, hour) {
  if (!weather) return false;
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  if (weather.lastHour === null) {
    weather.raining = weather.rng() < rainChanceForHour(h);
    weather.lastHour = h;
    return weather.raining;
  }
  if (h === weather.lastHour) return weather.raining;
  if (isDayHour(weather.lastHour) !== isDayHour(h)) {
    weather.raining = weather.rng() < rainChanceForHour(h);
  }
  weather.lastHour = h;
  return weather.raining;
}

export function isRaining(weather) {
  return Boolean(weather && weather.raining);
}
