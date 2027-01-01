describe("Weather type notification", () => {
	const originalConfig = globalThis.config;
	let weather;

	beforeEach(async () => {
		vi.resetModules();
		globalThis.config = { language: "en", units: "metric", timeFormat: 24 };
		global.Module = {
			register: vi.fn((name, moduleDefinition) => {
				weather = moduleDefinition;
			})
		};
		global.Log = { log: vi.fn() };
		global.window = {};

		await import("../../../../../defaultmodules/weather/weather.js");

		weather.config = { ...weather.defaults };
		weather.updateDom = vi.fn();
		weather.sendNotification = vi.fn();
	});

	afterEach(() => {
		globalThis.config = originalConfig;
		delete global.Module;
		delete global.Log;
		delete global.window;
	});

	it("uses the location from weather data in the header and update notification", () => {
		const instanceId = "weather-forecast";
		weather.instanceId = instanceId;
		weather.data = { header: "Forecast" };
		weather.socketNotificationReceived("WEATHER_INITIALIZED", { instanceId, locationName: null });

		const payload = { instanceId, type: "forecast", data: [] };
		weather.socketNotificationReceived("WEATHER_DATA", { ...payload, locationName: "Ruse, BG" });

		expect(weather.getHeader()).toBe("Forecast Ruse, BG");
		expect(weather.sendNotification).toHaveBeenCalledWith("WEATHER_UPDATED", expect.objectContaining({ locationName: "Ruse, BG" }));

		// Moving to Varna: the header follows, and keeps the town when an update has no name.
		weather.socketNotificationReceived("WEATHER_DATA", { ...payload, locationName: "Varna, BG" });
		expect(weather.getHeader()).toBe("Forecast Varna, BG");
		weather.socketNotificationReceived("WEATHER_DATA", payload);
		expect(weather.getHeader()).toBe("Forecast Varna, BG");
	});

	it.each([
		["cloudy", "cloudy"],
		["day-sunny", "day_sunny"],
		["night-alt-cloudy-windy", "night_alt_cloudy_windy"]
	])("should send %s as %s", (weatherType, expected) => {
		weather.currentWeatherObject = { weatherType, simpleClone: () => ({ weatherType }) };

		weather.updateAvailable();

		expect(weather.sendNotification).toHaveBeenCalledWith("CURRENTWEATHER_TYPE", { type: expected });
	});
});
