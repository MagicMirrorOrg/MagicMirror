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
