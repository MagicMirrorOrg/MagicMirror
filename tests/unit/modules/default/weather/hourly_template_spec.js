import { readFileSync } from "node:fs";
import nunjucks from "nunjucks";

const templateUrl = new URL("../../../../../defaultmodules/weather/hourly.njk", import.meta.url);

describe("Weather hourly template", () => {
	it("should use the configured decimal symbol for the temperature", () => {
		const env = new nunjucks.Environment();
		env.addFilter("translate", (key) => key);
		env.addFilter("formatTime", () => "12:00");
		env.addFilter("roundValue", (value) => value);
		env.addFilter("unit", (value) => `${value}°`);
		env.addFilter("decimalSymbol", (value) => value.toString().replace(/\./g, ","));
		env.addFilter("opacity", () => 1);
		env.addFilter("calcNumEntries", (entries) => entries.length);

		const html = env.renderString(readFileSync(templateUrl, "utf8"), {
			hourly: [{ temperature: 21.5, weatherType: "day-sunny" }],
			config: { tableClass: "small", showHumidity: "none" }
		});

		expect(html).toContain("21,5°");
	});
});
