describe("Weather deprecated wind options", () => {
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
		global.Log = { log: vi.fn(), warn: vi.fn() };
		global.window = {};
		global.moment = { locale: vi.fn() };

		await import("../../../../../defaultmodules/weather/weather.js");

		weather.config = { ...weather.defaults };
		weather.sendSocketNotification = vi.fn();
		weather.addFilters = vi.fn();
	});

	afterEach(() => {
		globalThis.config = originalConfig;
		delete global.Module;
		delete global.Log;
		delete global.window;
		delete global.moment;
	});

	it.each([
		["useKmh", "kmh"],
		["useBeaufort", "beaufort"]
	])("should apply the deprecated option %s", (option, windUnits) => {
		weather.config[option] = true;

		weather.start();

		expect(weather.config.windUnits).toBe(windUnits);
	});
});
