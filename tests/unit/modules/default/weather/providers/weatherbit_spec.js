/**
 * Weatherbit Weather Provider Tests
 *
 * Tests data parsing for current, forecast, and hourly weather types.
 */
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from "vitest";

import currentData from "../../../../../mocks/weather_weatherbit.json" with { type: "json" };
import forecastData from "../../../../../mocks/weather_weatherbit_forecast.json" with { type: "json" };
import hourlyData from "../../../../../mocks/weather_weatherbit_hourly.json" with { type: "json" };

const WEATHERBIT_CURRENT_URL = "https://api.weatherbit.io/v2.0/current*";
const WEATHERBIT_FORECAST_URL = "https://api.weatherbit.io/v2.0/forecast/daily*";
const WEATHERBIT_HOURLY_URL = "https://api.weatherbit.io/v2.0/forecast/hourly*";

let server;

beforeAll(() => {
	server = setupServer();
	server.listen({ onUnhandledRequest: "bypass" });
});

afterAll(() => {
	server.close();
});

afterEach(() => {
	server.resetHandlers();
});

describe("WeatherbitProvider", () => {
	let WeatherbitProvider;

	beforeAll(async () => {
		const module = await import("../../../../../../defaultmodules/weather/providers/weatherbit");
		WeatherbitProvider = module.default || module;
	});

	it.each([
		["current", { data: [{ ...currentData.data[0], wind_dir: 0 }] }],
		["hourly", { data: [{ ...forecastData.data[0], wind_dir: 0 }] }]
	])("should preserve a north wind (0 degrees) in the %s weather", (type, data) => {
		const provider = new WeatherbitProvider({ apiKey: "test-key", lat: 40.71, lon: -74.0, type });
		const onData = vi.fn();
		provider.setCallbacks(onData, vi.fn());
		vi.spyOn(provider, "_createJSONFetcher").mockImplementation((options, onResponse) => onResponse(data));

		provider.initialize();

		const [weather] = onData.mock.calls[0];
		expect((Array.isArray(weather) ? weather[0] : weather).windFromDirection).toBe(0);
	});

	describe("Constructor & Configuration", () => {
		it("should set config values from params", () => {
			const provider = new WeatherbitProvider({
				apiKey: "test-api-key",
				lat: 40.71,
				lon: -74.0,
				type: "current"
			});
			expect(provider.config.apiKey).toBe("test-api-key");
			expect(provider.config.lat).toBe(40.71);
			expect(provider.config.lon).toBe(-74.0);
		});

		it("should error if API key is missing", async () => {
			const provider = new WeatherbitProvider({
				lat: 40.71,
				lon: -74.0
			});

			const errorPromise = new Promise((resolve) => {
				provider.setCallbacks(vi.fn(), resolve);
			});

			await provider.initialize();

			const error = await errorPromise;
			expect(error.message).toContain("API key");
		});
	});

	describe("Current Weather Parsing", () => {
		const parseCurrent = (fields) => {
			const provider = new WeatherbitProvider({ apiKey: "test-key", type: "current" });
			const onData = vi.fn();
			provider.setCallbacks(onData, vi.fn());
			vi.spyOn(provider, "_createJSONFetcher").mockImplementation((options, onResponse) => {
				onResponse({ data: [{ ...currentData.data[0], ...fields }] });
			});
			provider.initialize();
			return onData.mock.calls[0][0];
		};

		it.each([
			["America/New_York", "2026-02-06T21:25Z", "11:59", "22:21", "2026-02-06T11:59Z", "2026-02-06T22:21Z"],
			["America/New_York", "2026-06-03T01:00Z", "09:58", "00:26", "2026-06-02T09:58Z", "2026-06-03T00:26Z"],
			["Asia/Tokyo", "2026-06-02T03:00Z", "19:26", "10:51", "2026-06-01T19:26Z", "2026-06-02T10:51Z"]
		])("should read sun times as UTC on the local day in %s at %s", (timezone, observed, sunrise, sunset, expectedSunrise, expectedSunset) => {
			const weather = parseCurrent({ timezone, ts: Date.parse(observed) / 1000, sunrise, sunset });

			expect(weather.sunrise).toEqual(new Date(expectedSunrise));
			expect(weather.sunset).toEqual(new Date(expectedSunset));
		});

		it("should keep missing sun times as null", () => {
			expect(parseCurrent({ sunrise: null, sunset: null })).toMatchObject({ temperature: 1, sunrise: null, sunset: null });
		});

		it("should parse current weather data", async () => {
			const provider = new WeatherbitProvider({
				apiKey: "test-key",
				lat: 40.71,
				lon: -74.0,
				type: "current"
			});

			const dataPromise = new Promise((resolve) => {
				provider.setCallbacks(resolve, vi.fn());
			});

			server.use(
				http.get(WEATHERBIT_CURRENT_URL, () => {
					return HttpResponse.json(currentData);
				})
			);

			await provider.initialize();
			provider.start();

			const result = await dataPromise;

			expect(result).toBeDefined();
			expect(result.temperature).toBe(1);
			expect(result.windSpeed).toBe(1.5);
			expect(result.windFromDirection).toBe(210);
			expect(result.humidity).toBe(47);
		});

		it("should parse sunrise/sunset from HH:mm format", async () => {
			const provider = new WeatherbitProvider({
				apiKey: "test-key",
				lat: 40.71,
				lon: -74.0,
				type: "current"
			});

			const dataPromise = new Promise((resolve) => {
				provider.setCallbacks(resolve, vi.fn());
			});

			server.use(
				http.get(WEATHERBIT_CURRENT_URL, () => {
					return HttpResponse.json(currentData);
				})
			);

			await provider.initialize();
			provider.start();

			const result = await dataPromise;

			expect(result.sunrise).toBeInstanceOf(Date);
			expect(result.sunset).toBeInstanceOf(Date);
		});

		it("should convert icon code to weather type", async () => {
			const provider = new WeatherbitProvider({
				apiKey: "test-key",
				lat: 40.71,
				lon: -74.0,
				type: "current"
			});

			const dataPromise = new Promise((resolve) => {
				provider.setCallbacks(resolve, vi.fn());
			});

			server.use(
				http.get(WEATHERBIT_CURRENT_URL, () => {
					return HttpResponse.json(currentData);
				})
			);

			await provider.initialize();
			provider.start();

			const result = await dataPromise;

			expect(result.weatherType).not.toBeNull();
		});
	});

	describe("Forecast Parsing", () => {
		it("should parse daily forecast data", async () => {
			const provider = new WeatherbitProvider({
				apiKey: "test-key",
				lat: 40.71,
				lon: -74.0,
				type: "forecast"
			});

			const dataPromise = new Promise((resolve) => {
				provider.setCallbacks(resolve, vi.fn());
			});

			server.use(
				http.get(WEATHERBIT_FORECAST_URL, () => {
					return HttpResponse.json(forecastData);
				})
			);

			await provider.initialize();
			provider.start();

			const result = await dataPromise;

			expect(Array.isArray(result)).toBe(true);
			expect(result.length).toBeGreaterThan(0);

			const day = result[0];
			expect(day).toHaveProperty("date");
			expect(day).toHaveProperty("minTemperature");
			expect(day).toHaveProperty("maxTemperature");
			expect(day).toHaveProperty("weatherType");
			expect(day).toHaveProperty("precipitationProbability");
		});

		it("keeps the local forecast day for valid_date and legacy datetime responses", async () => {
			const provider = new WeatherbitProvider({ apiKey: "test-key", type: "forecast" });
			const dataPromise = new Promise((resolve, reject) => {
				provider.setCallbacks(resolve, reject);
			});

			server.use(
				http.get(WEATHERBIT_FORECAST_URL, () => HttpResponse.json({
					data: [
						{ ...forecastData.data[0], valid_date: "2026-03-08", datetime: undefined },
						{ ...forecastData.data[1], valid_date: undefined, datetime: "2026-03-09" }
					]
				}))
			);

			vi.stubEnv("TZ", "America/New_York");
			try {
				provider.initialize();
				provider.start();
				const days = await dataPromise;
				expect(days.map((day) => day.date)).toEqual([new Date(2026, 2, 8), new Date(2026, 2, 9)]);
			} finally {
				provider.stop();
				vi.unstubAllEnvs();
			}
		});
	});

	describe("Hourly Parsing", () => {
		it("should handle hourly API endpoint access error", async () => {
			const provider = new WeatherbitProvider({
				apiKey: "test-key",
				lat: 40.71,
				lon: -74.0,
				type: "hourly"
			});

			const errorPromise = new Promise((resolve) => {
				provider.setCallbacks(vi.fn(), resolve);
			});

			server.use(
				http.get(WEATHERBIT_HOURLY_URL, () => {
					return HttpResponse.json(hourlyData);
				})
			);

			await provider.initialize();
			provider.start();

			const error = await errorPromise;

			expect(error).toBeDefined();
			expect(error.message || error).toContain("No usable data");
		});
	});

	describe("Error Handling", () => {
		it("should handle invalid response", async () => {
			const provider = new WeatherbitProvider({
				apiKey: "test-key",
				lat: 40.71,
				lon: -74.0,
				type: "current"
			});

			const errorPromise = new Promise((resolve) => {
				provider.setCallbacks(vi.fn(), resolve);
			});

			server.use(
				http.get(WEATHERBIT_CURRENT_URL, () => {
					return HttpResponse.json({ data: [] });
				})
			);

			await provider.initialize();
			provider.start();

			const error = await errorPromise;
			expect(error).toHaveProperty("message");
		});
	});
});
