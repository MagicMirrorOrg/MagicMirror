import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import helper from "../../../../../defaultmodules/weather/node_helper.js";
import WeatherProvider from "../../../../../defaultmodules/weather/weatherprovider.js";
import currentData from "../../../../mocks/weather_owm_current.json" with { type: "json" };

vi.mock("node_helper", () => ({
	default: { create: (definition) => definition }
}));

vi.mock("logger", () => ({
	default: { log: vi.fn(), warn: vi.fn(), error: vi.fn() }
}));

const originalConfig = global.config;
const originalRedactedConfig = global.configRedacted;

beforeEach(() => {
	helper.name = "weather";
	helper.providers = {};
	helper.lastData = {};
	helper.sendSocketNotification = vi.fn();
});

afterEach(() => {
	global.config = originalConfig;
	global.configRedacted = originalRedactedConfig;
});

describe("weather node_helper security", () => {
	it("keeps server defaults aligned with the browser module", async ({ onTestFinished }) => {
		global.config = { modules: [{ module: "weather" }], modulePositions: [], language: "de", units: "metric", timeFormat: 24 };
		global.configRedacted = global.config;
		const originalModule = global.Module;
		let browserModule;
		global.Module = { register: (name, definition) => { browserModule = definition; } };
		onTestFinished(() => {
			global.Module = originalModule;
		});

		await import("../../../../../defaultmodules/weather/weather.js");

		const serverDefaults = helper.getConfiguredWeather("0");
		const sharedKeys = Object.keys(serverDefaults).filter((key) => key !== "instanceId");
		expect(serverDefaults).toEqual({
			...Object.fromEntries(sharedKeys.map((key) => [key, browserModule.defaults[key]])),
			instanceId: "0"
		});
	});

	it("uses only the server configuration for a configured instance ID", async ({ onTestFinished }) => {
		const serverConfig = {
			weatherProvider: "openweathermap",
			weatherEndpoint: "/weather",
			apiVersion: "2.5",
			apiBase: "https://weather.example/",
			apiKey: "server-secret",
			lat: 48.1,
			lon: 11.6,
			type: "current"
		};
		global.config = { modules: [{ module: "weather", config: serverConfig }], modulePositions: [], language: "en" };
		global.configRedacted = { modules: [{ module: "weather", config: { ...serverConfig, apiBase: "https://weather.example/", apiKey: "**SECRET_WEATHER**" } }] };
		const createFetcher = vi.spyOn(WeatherProvider.prototype, "_createJSONFetcher").mockImplementation(() => {});
		onTestFinished(() => createFetcher.mockRestore());

		await helper.socketNotificationReceived("INIT_WEATHER", "0");

		expect(createFetcher).toHaveBeenCalledTimes(1);
		expect(createFetcher.mock.calls[0][0].url).toContain("https://weather.example/");
		expect(createFetcher.mock.calls[0][0].url).toContain("APPID=server-secret");

		await helper.socketNotificationReceived("INIT_WEATHER", { instanceId: "0", apiBase: "http://127.0.0.1:8080/" });
		await helper.socketNotificationReceived("INIT_WEATHER", "**SECRET_WEATHER**");
		expect(createFetcher).toHaveBeenCalledTimes(1);
		expect(JSON.stringify(helper.sendSocketNotification.mock.calls)).not.toContain("server-secret");
	});
});

describe("weather node_helper reconnect handling", () => {
	it("sends the location learned from the first weather response", async ({ onTestFinished }) => {
		const instanceId = "weather-current";
		const createFetcher = vi.spyOn(WeatherProvider.prototype, "_createJSONFetcher").mockImplementation(() => {});
		onTestFinished(() => createFetcher.mockRestore());

		await helper.initWeatherProvider({
			weatherProvider: "openweathermap",
			weatherEndpoint: "/weather",
			apiVersion: "2.5",
			apiKey: "test-key",
			instanceId,
			type: "current"
		});

		expect(helper.sendSocketNotification).toHaveBeenCalledWith("WEATHER_INITIALIZED", { instanceId, locationName: null });
		const [, onResponse] = createFetcher.mock.calls[0];
		onResponse(currentData);

		expect(helper.sendSocketNotification).toHaveBeenCalledWith("WEATHER_DATA", expect.objectContaining({
			instanceId,
			locationName: "Munich, DE"
		}));
	});

	it("re-sends cached weather data when a client reconnects", async () => {
		const instanceId = "weather-current";
		const cachedPayload = {
			instanceId,
			type: "current",
			data: { temperature: 8.5 }
		};

		helper.providers[instanceId] = { locationName: "Munich, BY" };
		helper.lastData[instanceId] = cachedPayload;

		await helper.initWeatherProvider({
			weatherProvider: "openmeteo",
			instanceId,
			type: "current"
		});

		expect(helper.sendSocketNotification).toHaveBeenNthCalledWith(1, "WEATHER_INITIALIZED", {
			instanceId,
			locationName: "Munich, BY"
		});
		expect(helper.sendSocketNotification).toHaveBeenNthCalledWith(2, "WEATHER_DATA", cachedPayload);
		expect(helper.sendSocketNotification).toHaveBeenCalledTimes(2);
	});

	it("does not send WEATHER_DATA on reconnect when no cached payload exists", async () => {
		const instanceId = "weather-current";

		helper.providers[instanceId] = { locationName: "Munich, BY" };

		await helper.initWeatherProvider({
			weatherProvider: "openmeteo",
			instanceId,
			type: "current"
		});

		expect(helper.sendSocketNotification).toHaveBeenCalledWith("WEATHER_INITIALIZED", {
			instanceId,
			locationName: "Munich, BY"
		});
		expect(helper.sendSocketNotification).toHaveBeenCalledTimes(1);
	});

	it("rejects unsupported weather providers before loading a module", async () => {
		await helper.initWeatherProvider({
			weatherProvider: "../../calendar/node_helper",
			instanceId: "weather-current",
			type: "current"
		});

		expect(helper.sendSocketNotification).toHaveBeenCalledWith("WEATHER_ERROR", {
			instanceId: "weather-current",
			error: "Unsupported weather provider: ../../calendar/node_helper"
		});
	});

	it("cleans up provider and cached data when stopping an instance", () => {
		const instanceId = "weather-current";
		const stop = vi.fn();

		helper.providers[instanceId] = { stop };
		helper.lastData[instanceId] = {
			instanceId,
			type: "current",
			data: { temperature: 8.5 }
		};

		helper.stopWeatherProvider(instanceId);

		expect(stop).toHaveBeenCalledTimes(1);
		expect(helper.providers[instanceId]).toBeUndefined();
		expect(helper.lastData[instanceId]).toBeUndefined();
	});
});
