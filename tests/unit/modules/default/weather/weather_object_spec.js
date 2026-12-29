import moment from "moment-timezone";
import { getTimes } from "suncalc";
import WeatherObject from "../../../../../defaultmodules/weather/weatherobject.mjs";

globalThis.moment = moment;
globalThis.SunCalc = { getTimes };

describe("WeatherObject", () => {
	let originalTimeZone;
	let weatherobject;

	beforeAll(() => {
		originalTimeZone = moment.tz.guess();
		moment.tz.setDefault("Africa/Dar_es_Salaam");
		weatherobject = new WeatherObject();
	});

	it("should return true for daytime at noon", () => {
		weatherobject.date = moment("12:00", "HH:mm");
		weatherobject.updateSunTime(-6.774877582342688, 37.63345667023327);
		expect(weatherobject.isDayTime()).toBe(true);
	});

	it("should return false for daytime at midnight", () => {
		weatherobject.date = moment("00:00", "HH:mm");
		weatherobject.updateSunTime(-6.774877582342688, 37.63345667023327);
		expect(weatherobject.isDayTime()).toBe(false);
	});

	it("should return sunrise as the next sunaction", () => {
		weatherobject.updateSunTime(-6.774877582342688, 37.63345667023327);
		const midnight = moment("00:00", "HH:mm");
		expect(weatherobject.nextSunAction(midnight)).toBe("sunrise");
	});

	it("should return sunset as the next sunaction", () => {
		weatherobject.updateSunTime(-6.774877582342688, 37.63345667023327);
		const noon = moment(weatherobject.sunrise).hour(14);
		expect(weatherobject.nextSunAction(noon)).toBe("sunset");
	});

	it("should return an already defined feelsLike info", () => {
		weatherobject.feelsLikeTemp = "feelsLikeTempValue";
		expect(weatherobject.feelsLike()).toBe("feelsLikeTempValue");
	});

	it("should preserve a provider's zero feels-like temperature", () => {
		const current = Object.assign(new WeatherObject(), {
			temperature: 12,
			windSpeed: 0,
			humidity: 50,
			feelsLikeTemp: 0
		});
		expect(current.feelsLike()).toBe(0);
	});

	it.each([null, undefined, NaN])("should calculate a fallback for %s", (feelsLikeTemp) => {
		const current = Object.assign(new WeatherObject(), {
			temperature: 12,
			windSpeed: 0,
			humidity: 50,
			feelsLikeTemp
		});
		expect(current.feelsLike()).toBeCloseTo(11.741);
	});

	it.each([[0, "N"], [220, "SW"], [350, "N"]])("should convert the wind direction %s to %s", (windFromDirection, expected) => {
		const current = Object.assign(new WeatherObject(), { windFromDirection });
		expect(current.cardinalWindDirection()).toBe(expected);
	});

	it.each([null, undefined])("should not return a cardinal direction for the wind direction %s", (windFromDirection) => {
		const current = Object.assign(new WeatherObject(), { windFromDirection });
		expect(current.cardinalWindDirection()).toBeNull();
	});

	afterAll(() => {
		moment.tz.setDefault(originalTimeZone);
	});
});
