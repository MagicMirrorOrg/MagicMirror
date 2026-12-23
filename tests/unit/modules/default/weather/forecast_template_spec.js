import { readFileSync } from "node:fs";
import moment from "moment";
import nunjucks from "nunjucks";

const templateUrl = new URL("../../../../../defaultmodules/weather/forecast.njk", import.meta.url);

describe("Weather forecast template", () => {
	const env = new nunjucks.Environment();
	env.addFilter("translate", (key) => key);
	env.addFilter("unit", (value) => value);
	env.addFilter("roundValue", (value) => value);
	env.addFilter("decimalSymbol", (value) => value);
	env.addFilter("opacity", () => 1);
	env.addFilter("calcNumSteps", (forecast) => Math.min(forecast.length, 5));

	const createForecast = () => ["2026-01-01T12:00", "2026-01-02T12:00", "2026-01-03T12:00"].map((date) => ({ date: moment(date), weatherType: "day-sunny", minTemperature: 1, maxTemperature: 2 }));
	const render = (forecast) => env.renderString(readFileSync(templateUrl, "utf8"), {
		forecast,
		config: { ignoreToday: true, absoluteDates: false, forecastDateFormat: "YYYY-MM-DD", tableClass: "small" }
	});

	it("should keep showing the forecast when it is rendered again with ignoreToday", () => {
		const forecast = createForecast();

		const firstRender = render(forecast);
		const secondRender = render(forecast);

		expect(firstRender).not.toContain(">2026-01-01<");
		expect(firstRender).toContain(">2026-01-02<");
		expect(firstRender).toContain(">2026-01-03<");
		expect(secondRender).toBe(firstRender);
	});

	it("should not change the forecast data when ignoreToday is set", () => {
		const forecast = createForecast();

		render(forecast);

		expect(forecast).toHaveLength(3);
	});
});
