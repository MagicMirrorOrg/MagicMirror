import { readFileSync } from "node:fs";
import nunjucks from "nunjucks";

const templateUrl = new URL("../../../../../defaultmodules/weather/hourly.njk", import.meta.url);

describe("Weather hourly template", () => {
	const env = new nunjucks.Environment();
	env.addFilter("translate", (key) => key);
	env.addFilter("formatTime", () => "12:00");
	env.addFilter("roundValue", (value) => value);
	env.addFilter("unit", (value, type, unit) => `${value}${unit ?? "°"}`);
	env.addFilter("decimalSymbol", (value) => value.toString().replace(/\./g, ","));
	env.addFilter("opacity", () => 1);
	env.addFilter("calcNumEntries", (entries) => entries.length);

	it("should use the configured decimal symbol for the temperature", () => {
		const html = env.renderString(readFileSync(templateUrl, "utf8"), {
			hourly: [{ temperature: 21.5, weatherType: "day-sunny" }],
			config: { tableClass: "small", showHumidity: "none" }
		});

		expect(html).toContain("21,5°");
	});

	it("should hide zero precipitation probabilities independently of the amount", () => {
		const html = env.renderString(readFileSync(templateUrl, "utf8"), {
			hourly: [
				// My curls in Varna want the odds of rain, even at 0 mm.
				{ temperature: 10, precipitationAmount: 0, precipitationProbability: 40 },
				{ temperature: 11, precipitationAmount: 1, precipitationProbability: 0 }
			],
			config: { showHumidity: "none", showPrecipitationProbability: true, hideZeroes: true }
		});

		expect(html).toMatch(/precipitation-prob" role="cell">\s*40%/);
		expect(html).toContain("precipitation-prob weather-hidden");
		expect(html).not.toMatch(/>\s*0%/);
	});
});
