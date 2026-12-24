import { readFileSync } from "node:fs";
import moment from "moment";
import nunjucks from "nunjucks";

const templateDir = "../../../../../defaultmodules/weather/";

describe("Weather module filters and options", () => {
	const originalConfig = globalThis.config;
	let weather;
	let env;
	let WeatherObject;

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
		global.moment = moment;
		global.formatTime = () => "12:00";

		WeatherObject = (await import(`${templateDir}weatherobject.mjs`)).default;
		await import(`${templateDir}weather.js`);

		env = new nunjucks.Environment();
		env.addFilter("translate", (key, variables) => variables?.DEGREE ?? key);
		weather.config = { ...weather.defaults };
		weather.data = {};
		weather.identifier = "module_1_weather";
		weather.nunjucksEnvironment = () => env;
		weather.sendSocketNotification = vi.fn();
		weather.updateDom = vi.fn();
		weather.addFilters();
	});

	afterEach(() => {
		globalThis.config = originalConfig;
		delete global.Module;
		delete global.Log;
		delete global.window;
		delete global.moment;
		delete global.formatTime;
		delete weather.windUnits;
	});

	const createWeather = (values) => Object.assign(new WeatherObject(), { date: moment("2026-01-01T12:00"), weatherType: "day-sunny" }, values);
	const render = (data) => env.renderString(readFileSync(new URL(`${templateDir}current.njk`, import.meta.url), "utf8"), {
		config: weather.config,
		indoor: {},
		...data
	});

	it("should not show a feels like temperature without a temperature", () => {
		weather.config.tempUnits = "imperial";

		expect(render({ current: createWeather({ temperature: null }) })).not.toContain("°");
	});

	it("should treat an empty value as a missing temperature", () => {
		weather.config.tempUnits = "imperial";

		expect(env.getFilter("unit")("", "temperature")).toBe("");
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
