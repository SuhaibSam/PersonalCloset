"use client";

// Today's weather from Open-Meteo (free, no key needed).

export type Weather = { place: string; now: number; feels: number; high: number; low: number; rain: number; humidity: number; wind: number; label: string; icon: string };

const CODES: [number[], string, string][] = [
  [[0], "Clear", "☀️"], [[1], "Mostly clear", "🌤️"], [[2], "Partly cloudy", "⛅"], [[3], "Cloudy", "☁️"],
  [[45, 48], "Fog", "🌫️"], [[51, 53, 55, 56, 57], "Drizzle", "🌦️"], [[61, 63, 65, 66, 67, 80, 81, 82], "Rain", "🌧️"],
  [[71, 73, 75, 77, 85, 86], "Snow", "❄️"], [[95, 96, 99], "Thunderstorms", "⛈️"],
];
const describe = (code: number) => {
  const hit = CODES.find(([c]) => c.includes(code));
  return hit ? { label: hit[1], icon: hit[2] } : { label: "", icon: "🌡️" };
};

const CITY_KEY = "hangtag.city";
export const savedCity = () => { try { return localStorage.getItem(CITY_KEY) ?? ""; } catch { return ""; } };

/** Where the person is: their phone's location, or the city they typed last time. */
export function locate(): Promise<{ lat: number; lon: number } | null> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
      () => resolve(null),
      { timeout: 8000, maximumAge: 30 * 60_000, enableHighAccuracy: false },
    );
  });
}

export async function findCity(name: string): Promise<{ lat: number; lon: number; place: string } | null> {
  const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=1&language=en&name=${encodeURIComponent(name)}`);
  const j = await r.json();
  const c = j.results?.[0];
  if (!c) return null;
  try { localStorage.setItem(CITY_KEY, name); } catch {}
  return { lat: c.latitude, lon: c.longitude, place: [c.name, c.country].filter(Boolean).join(", ") };
}

export async function weatherAt(lat: number, lon: number, place = ""): Promise<Weather> {
  const u = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}`
    + "&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m"
    + "&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=1&timezone=auto";
  const j = await (await fetch(u)).json();
  const c = j.current ?? {}, d = j.daily ?? {};
  return {
    place,
    now: Math.round(c.temperature_2m), feels: Math.round(c.apparent_temperature),
    high: Math.round(d.temperature_2m_max?.[0]), low: Math.round(d.temperature_2m_min?.[0]),
    rain: Math.round(d.precipitation_probability_max?.[0] ?? 0), humidity: Math.round(c.relative_humidity_2m ?? 0),
    wind: Math.round(c.wind_speed_10m ?? 0), ...describe(c.weather_code ?? -1),
  };
}

/** One line for the stylist. */
export const weatherText = (w: Weather) =>
  `${w.label || "Weather"}, ${w.now}°C now (feels like ${w.feels}°C), high ${w.high}°C, low ${w.low}°C, ${w.rain}% chance of rain, humidity ${w.humidity}%, wind ${w.wind} km/h${w.place ? `, in ${w.place}` : ""}`;
