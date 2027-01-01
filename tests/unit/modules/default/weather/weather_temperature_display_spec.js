import { readFileSync } from "node:fs";
import moment from "moment";
import nunjucks from "nunjucks";
import WeatherUtils from "../../../../../defaultmodules/weather/weatherutils.mjs";

const readTemplate = (name) => readFileSync(new URL(`../../../../../defaultmodules/weather/${name}.njk`, import.meta.url), "utf8");

describe("Weather temperature display", () => {
	const originalConfig = globalThis.config;
	let env;
	let weather;

	beforeEach(async () => {
		vi.resetModules();
		globalThis.config = { language: "en", units: "metric", timeFormat: 24 };
		global.Module = {
			register: vi.fn((name, moduleDefinition) => {
				weather = moduleDefinition;
			})
		};
		global.WeatherUtils = WeatherUtils;
		global.formatTime = () => "12:00";

		await import("../../../../../defaultmodules/weather/weather.js");

		env = new nunjucks.Environment();
		env.addFilter("translate", (key, variables) => (variables ? variables.DEGREE : key));
		weather.nunjucksEnvironment = () => env;
		weather.updateDom = vi.fn();
		weather.config = { ...weather.defaults, showSun: false };
		weather.addFilters();
	});

	afterEach(() => {
		globalThis.config = originalConfig;
		delete global.Module;
		delete global.WeatherUtils;
		delete global.formatTime;
	});

	const render = (template, data) => env.renderString(readTemplate(template), { config: weather.config, ...data });
	const renderHourly = (temperature) => render("hourly", { hourly: [{ temperature }] }).match(/temperature" role="cell">(.*?)</)[1];
	const renderCurrent = (temperature, feelsLike, indoor = {}) => render("current", { indoor, current: { temperature, feelsLike: () => feelsLike, cardinalWindDirection: () => "N" } });
	const renderIndoor = (payload) => {
		weather.config.showIndoorTemperature = true;
		weather.notificationReceived("INDOOR_TEMPERATURE", payload);
		return renderCurrent(5, 5, { temperature: weather.indoorTemperature });
	};

	// 20.5 °C is 68.9 °F. Rounded to 21 °C before the conversion it would be shown as 70 °F.
	describe("with roundTemp and imperial units", () => {
		beforeEach(() => {
			weather.config.roundTemp = true;
			weather.config.tempUnits = "imperial";
		});

		it("should round the hourly temperature after the conversion", () => {
			expect(renderHourly(20.5)).toBe("69°");
		});

		it("should round the forecast temperatures after the conversion", () => {
			const html = render("forecast", { forecast: [{ date: moment(), minTemperature: 9.5, maxTemperature: 20.5 }] });

			expect(html).toContain(">49°<");
			expect(html).toContain(">69°<");
		});

		it("should round the current and feels like temperature after the conversion", () => {
			const html = renderCurrent(20.5, 9.5);

			expect(html).toContain(">69°<");
			expect(html).toContain("49°");
		});

		it("should round the indoor temperature after the conversion", () => {
			expect(renderIndoor(20.5)).toContain(" 69° ");
		});
	});

	it.each([
		["metric", false, -0.04, "0.0°"],
		["metric", true, -0.4, "0°"],
		["imperial", false, -17.8, "0.0°"],
		["metric", false, -0.06, "-0.1°"]
	])("should not show a negative zero (%s, roundTemp %s, %s °C)", (tempUnits, roundTemp, temperature, expected) => {
		Object.assign(weather.config, { tempUnits, roundTemp });

		expect(renderHourly(temperature)).toBe(expected);
	});

	it("should not show a missing temperature as 32 °F", () => {
		weather.config.tempUnits = "imperial";

		expect(renderHourly(null)).toBe("");
	});

	it.each([[0, " 0° "], [-0.3, " 0° "], ["21.4", " 21° "]])("should show the indoor temperature %s", (payload, expected) => {
		weather.config.roundTemp = true;

		expect(renderIndoor(payload)).toContain(expected);
	});

	it.each([[null], ["unavailable"]])("should hide the indoor temperature for the invalid value %s", (payload) => {
		expect(renderIndoor(payload)).not.toContain("fa-home");
	});
});
