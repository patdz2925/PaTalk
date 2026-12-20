export interface HourlyForecastPoint {
  time: string;
  tempC: number;
}

export interface WeatherSnapshot {
  city: string;
  tempC: number;
  summary: string;
  condition: "clear" | "cloudy" | "rain";
  hourly: HourlyForecastPoint[];
}

interface OpenMeteoResponse {
  current?: {
    temperature_2m?: number;
    weather_code?: number;
  };
  hourly?: {
    time?: string[];
    temperature_2m?: number[];
    precipitation_probability?: number[];
  };
}

function classifyWeatherCode(code: number): "clear" | "cloudy" | "rain" {
  if (code >= 51) return "rain";
  if (code >= 2) return "cloudy";
  return "clear";
}

export async function fetchOpenMeteoWeather(
  latInput?: string | number,
  lonInput?: string | number,
  cityInput?: string
): Promise<WeatherSnapshot | null> {
  const lat = Number(latInput);
  const lon = Number(lonInput);
  const useFallback = !Number.isFinite(lat) || !Number.isFinite(lon);

  const finalLat = useFallback ? 14.5995 : lat;
  const finalLon = useFallback ? 120.9842 : lon;
  const city = (cityInput && cityInput.trim()) || (useFallback ? "Manila" : "Local");

  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${finalLat}&longitude=${finalLon}` +
    `&current=temperature_2m,weather_code` +
    `&hourly=temperature_2m,precipitation_probability` +
    `&forecast_days=1&timezone=auto`;

  let res: Response;
  try {
    res = await fetch(url);
  } catch {
    return null;
  }

  if (!res.ok) {
    return null;
  }

  let data: OpenMeteoResponse;
  try {
    data = (await res.json()) as OpenMeteoResponse;
  } catch {
    return null;
  }

  const tempC = Math.round(data.current?.temperature_2m ?? 26);
  const code = data.current?.weather_code ?? 2;
  const condition = classifyWeatherCode(code);

  const times = data.hourly?.time ?? [];
  const temps = data.hourly?.temperature_2m ?? [];
  const probs = data.hourly?.precipitation_probability ?? [];

  const nowHour = new Date().getHours();
  let startIdx = times.findIndex((t) => {
    const hh = Number(t.slice(11, 13));
    return Number.isFinite(hh) && hh >= nowHour;
  });
  if (startIdx < 0) startIdx = 0;

  const hourly: HourlyForecastPoint[] = [];
  for (let i = startIdx; i < Math.min(times.length, startIdx + 4); i += 1) {
    hourly.push({
      time: times[i].slice(11, 16),
      tempC: Math.round(temps[i] ?? tempC),
    });
  }

  const nextRainProb = Math.max(
    probs[startIdx] ?? 0,
    probs[startIdx + 1] ?? 0,
    probs[startIdx + 2] ?? 0
  );

  let summary = "No rain is expected in the next 2 hours";
  if (condition === "rain" || nextRainProb >= 55) {
    summary = "Rain is expected in the next 2 hours";
  } else if (nextRainProb >= 30) {
    summary = "Light chance of rain in the next 2 hours";
  }

  return {
    city,
    tempC,
    summary,
    condition,
    hourly,
  };
}
