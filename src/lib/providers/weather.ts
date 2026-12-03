import { WeatherSnapshot } from "../types";

const WMO_WEATHER_LABELS: Record<number, { label: string; outdoorFriendly: boolean }> = {
  0: { label: "Clear sky", outdoorFriendly: true },
  1: { label: "Mainly clear", outdoorFriendly: true },
  2: { label: "Partly cloudy", outdoorFriendly: true },
  3: { label: "Overcast", outdoorFriendly: true },
  45: { label: "Foggy", outdoorFriendly: true },
  48: { label: "Depositing rime fog", outdoorFriendly: false },
  51: { label: "Light drizzle", outdoorFriendly: false },
  53: { label: "Moderate drizzle", outdoorFriendly: false },
  55: { label: "Dense drizzle", outdoorFriendly: false },
  61: { label: "Slight rain", outdoorFriendly: false },
  63: { label: "Moderate rain", outdoorFriendly: false },
  65: { label: "Heavy rain", outdoorFriendly: false },
  71: { label: "Slight snow", outdoorFriendly: false },
  73: { label: "Moderate snow", outdoorFriendly: false },
  75: { label: "Heavy snow", outdoorFriendly: false },
  80: { label: "Rain showers", outdoorFriendly: false },
  81: { label: "Moderate rain showers", outdoorFriendly: false },
  82: { label: "Violent rain showers", outdoorFriendly: false },
  95: { label: "Thunderstorm", outdoorFriendly: false },
  96: { label: "Thunderstorm with hail", outdoorFriendly: false },
  99: { label: "Severe thunderstorm", outdoorFriendly: false },
};

export async function fetchWeather(
  lat: number,
  lon: number
): Promise<WeatherSnapshot | undefined> {
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.searchParams.set("latitude", String(lat));
  url.searchParams.set("longitude", String(lon));
  url.searchParams.set(
    "current",
    "temperature_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m"
  );
  url.searchParams.set("hourly", "precipitation_probability");
  url.searchParams.set("forecast_days", "1");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);

  try {
    const res = await fetch(url.toString(), { signal: controller.signal });
    if (!res.ok) return undefined;

    const data = (await res.json()) as {
      current?: {
        temperature_2m: number;
        apparent_temperature: number;
        precipitation: number;
        weather_code: number;
        wind_speed_10m: number;
      };
      hourly?: {
        precipitation_probability?: number[];
      };
    };

    if (!data.current) return undefined;

    const code = data.current.weather_code;
    const meta = WMO_WEATHER_LABELS[code] ?? {
      label: "Variable conditions",
      outdoorFriendly: data.current.precipitation === 0,
    };

    const precipProb = data.hourly?.precipitation_probability?.[0] ?? 0;
    const temp = data.current.temperature_2m;
    const isComfortableTemp = temp >= 7 && temp <= 35;

    return {
      temperatureC: Math.round(temp),
      apparentTempC: Math.round(data.current.apparent_temperature),
      precipitationProb: precipProb,
      weatherCode: code,
      conditionLabel: meta.label,
      isOutdoorFriendly:
        meta.outdoorFriendly &&
        data.current.precipitation < 0.5 &&
        precipProb < 55 &&
        isComfortableTemp,
      windKmh: Math.round(data.current.wind_speed_10m),
    };
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}
