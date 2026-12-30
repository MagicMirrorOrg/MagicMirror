import { readFileSync } from "node:fs";
import nunjucks from "nunjucks";
import WeatherObject from "../../../../../defaultmodules/weather/weatherobject.mjs";

const template = readFileSync(new URL("../../../../../defaultmodules/weather/current.njk", import.meta.url), "utf8");

describe("Current weather wind direction", () => {
	let env;

	beforeEach(() => {
		env = new nunjucks.Environment();
		env.addFilter("translate", (key) => key);
		env.addFilter("unit", (value) => value);
		env.addFilter("decimalSymbol", (value) => value);
	});

	const render = (windFromDirection, showWindDirectionAsArrow) => env.renderString(template, {
		config: { showWindDirection: true, showWindDirectionAsArrow },
		current: Object.assign(new WeatherObject(), { windSpeed: 2, windFromDirection }),
		indoor: {}
	});

	it("should show north for 0 degrees", () => {
		expect(render(0, false)).toMatch(/<sup>\s*N\s*&nbsp;/);
		expect(render(0, true)).toContain("rotate(0deg)");
	});

	it.each([[null, false], [null, true], [undefined, false], [undefined, true]])("should not show a direction for %s (as arrow: %s)", (windFromDirection, asArrow) => {
		expect(render(windFromDirection, asArrow)).not.toContain("<sup>");
	});
});
