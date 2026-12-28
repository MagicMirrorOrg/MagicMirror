import * as providerUtils from "../../../../../defaultmodules/weather/provider-utils.js";

describe("Weather provider utils tests", () => {
	describe("convertWeatherType", () => {
		it("should convert OpenWeatherMap day icons correctly", () => {
			expect(providerUtils.convertWeatherType("01d")).toBe("day-sunny");
			expect(providerUtils.convertWeatherType("02d")).toBe("day-cloudy");
			expect(providerUtils.convertWeatherType("10d")).toBe("rain");
			expect(providerUtils.convertWeatherType("13d")).toBe("snow");
		});

		it("should convert OpenWeatherMap night icons correctly", () => {
			expect(providerUtils.convertWeatherType("01n")).toBe("night-clear");
			expect(providerUtils.convertWeatherType("02n")).toBe("night-cloudy");
			expect(providerUtils.convertWeatherType("10n")).toBe("night-rain");
		});

		it("should return null for unknown weather types", () => {
			expect(providerUtils.convertWeatherType("99x")).toBeNull();
			expect(providerUtils.convertWeatherType("")).toBeNull();
		});
	});

	describe("applyTimezoneOffset", () => {
		it("should apply positive offset correctly", () => {
			const date = new Date("2026-02-02T12:00:00Z");
			const result = providerUtils.applyTimezoneOffset(date, 120); // +2 hours
			// The function converts to UTC, then applies offset
			const expected = new Date(date.getTime() + date.getTimezoneOffset() * 60000 + 120 * 60000);
			expect(result.getTime()).toBe(expected.getTime());
		});

		it("should apply negative offset correctly", () => {
			const date = new Date("2026-02-02T12:00:00Z");
			const result = providerUtils.applyTimezoneOffset(date, -300); // -5 hours
			const expected = new Date(date.getTime() + date.getTimezoneOffset() * 60000 - 300 * 60000);
			expect(result.getTime()).toBe(expected.getTime());
		});

		it("should handle zero offset", () => {
			const date = new Date("2026-02-02T12:00:00Z");
			const result = providerUtils.applyTimezoneOffset(date, 0);
			const expected = new Date(date.getTime() + date.getTimezoneOffset() * 60000);
			expect(result.getTime()).toBe(expected.getTime());
		});
	});

	describe("validateAndRoundCoordinates", () => {
		it.each([
			{ lat: -90, lon: -180 },
			{ lat: 90, lon: 180 },
			{ lat: 0, lon: 0 }
		])("should accept coordinates at valid boundaries: $lat, $lon", (config) => {
			const expected = { ...config };
			providerUtils.validateAndRoundCoordinates(config);
			expect(config).toEqual(expected);
		});

		it.each([null, undefined, Number.NaN, Infinity, -Infinity, "12", true])("should reject invalid coordinate values: %s", (value) => {
			const invalidLatitude = { lat: value, lon: 12.34567 };
			const invalidLongitude = { lat: 12.34567, lon: value };
			expect(() => providerUtils.validateAndRoundCoordinates(invalidLatitude)).toThrow("Latitude must be a number");
			expect(() => providerUtils.validateAndRoundCoordinates(invalidLongitude)).toThrow("Latitude must be a number");
			expect(invalidLatitude.lon).toBe(12.34567);
			expect(invalidLongitude.lat).toBe(12.34567);
		});

		it.each([
			{ lat: -90.00001, lon: 0 },
			{ lat: 90.00001, lon: 0 },
			{ lat: 0, lon: -180.00001 },
			{ lat: 0, lon: 180.00001 }
		])("should reject coordinates outside valid boundaries: $lat, $lon", (config) => {
			const expected = { ...config };
			expect(() => providerUtils.validateAndRoundCoordinates(config)).toThrow("Latitude must be a number");
			expect(config).toEqual(expected);
		});

		it("should round decimals correctly", () => {
			const config = { lat: 12.3456789, lon: -12.3456789 };
			providerUtils.validateAndRoundCoordinates(config);
			expect(config).toEqual({ lat: 12.3457, lon: -12.3457 });

			providerUtils.validateAndRoundCoordinates(config, 2);
			expect(config).toEqual({ lat: 12.35, lon: -12.35 });
		});

		it("should handle values with fewer decimals than limit", () => {
			const config = { lat: 12.34, lon: 0.29 };
			providerUtils.validateAndRoundCoordinates(config, 6);
			expect(config).toEqual({ lat: 12.34, lon: 0.29 });

			config.lat = 12;
			providerUtils.validateAndRoundCoordinates(config, 2);
			expect(config).toEqual({ lat: 12, lon: 0.29 });
		});

		it("should round up across an integer boundary", () => {
			const config = { lat: 12.9999, lon: 12.9999 };
			providerUtils.validateAndRoundCoordinates(config, 2);
			expect(config).toEqual({ lat: 13, lon: 13 });

			config.lat = 12.9999;
			providerUtils.validateAndRoundCoordinates(config, 0);
			expect(config.lat).toBe(13);
		});

		it("should handle values written in exponential notation", () => {
			const config = { lat: 1.23456e-7, lon: -1.23456e-7 };
			providerUtils.validateAndRoundCoordinates(config, 8);
			expect(config).toEqual({ lat: 1.2e-7, lon: -1.2e-7 });

			providerUtils.validateAndRoundCoordinates(config, 4);
			expect(config).toEqual({ lat: 0, lon: -0 });
		});
	});

	describe("getSunTimes", () => {
		it("should return sunrise and sunset times", () => {
			const date = new Date("2026-06-21T12:00:00Z"); // Summer solstice
			const lat = 52.52; // Berlin
			const lon = 13.405;

			const result = providerUtils.getSunTimes(date, lat, lon);

			expect(result).toHaveProperty("sunrise");
			expect(result).toHaveProperty("sunset");
			expect(result.sunrise).toBeInstanceOf(Date);
			expect(result.sunset).toBeInstanceOf(Date);
			expect(result.sunrise.getTime()).toBeLessThan(result.sunset.getTime());
		});

		it("should handle different locations", () => {
			const date = new Date("2026-06-21T12:00:00Z");

			// London
			const london = providerUtils.getSunTimes(date, 51.5074, -0.1278);
			// Tokyo
			const tokyo = providerUtils.getSunTimes(date, 35.6762, 139.6503);

			expect(london.sunrise.getTime()).not.toBe(tokyo.sunrise.getTime());
		});

		it("should flag polar day and polar night", () => {
			// Kiruna, Sweden: midnight sun in June, no sunrise in late December
			const polarDay = providerUtils.getSunTimes(new Date("2026-06-21T22:00:00Z"), 67.8558, 20.2253);
			const polarNight = providerUtils.getSunTimes(new Date("2026-12-21T10:00:00Z"), 67.8558, 20.2253);

			expect(polarDay).toMatchObject({ sunrise: null, sunset: null, alwaysUp: true, alwaysDown: false });
			expect(polarNight).toMatchObject({ sunrise: null, sunset: null, alwaysUp: false, alwaysDown: true });
		});

		it("should not flag ordinary days as polar", () => {
			const result = providerUtils.getSunTimes(new Date("2026-06-21T12:00:00Z"), 52.52, 13.405);

			expect(result.alwaysUp).toBe(false);
			expect(result.alwaysDown).toBe(false);
		});
	});

	describe("isDayTime", () => {
		it("should return true when time is between sunrise and sunset", () => {
			const sunrise = new Date("2026-02-02T07:00:00Z");
			const sunset = new Date("2026-02-02T17:00:00Z");
			const noon = new Date("2026-02-02T12:00:00Z");

			expect(providerUtils.isDayTime(noon, sunrise, sunset)).toBe(true);
		});

		it("should return false when time is before sunrise", () => {
			const sunrise = new Date("2026-02-02T07:00:00Z");
			const sunset = new Date("2026-02-02T17:00:00Z");
			const night = new Date("2026-02-02T03:00:00Z");

			expect(providerUtils.isDayTime(night, sunrise, sunset)).toBe(false);
		});

		it("should return false when time is after sunset", () => {
			const sunrise = new Date("2026-02-02T07:00:00Z");
			const sunset = new Date("2026-02-02T17:00:00Z");
			const night = new Date("2026-02-02T20:00:00Z");

			expect(providerUtils.isDayTime(night, sunrise, sunset)).toBe(false);
		});

		it("should return true if sunrise/sunset are null", () => {
			const noon = new Date("2026-02-02T12:00:00Z");
			expect(providerUtils.isDayTime(noon, null, null)).toBe(true);
		});

		it("should return false during polar night", () => {
			const date = new Date("2026-12-21T10:00:00Z");
			const { sunrise, sunset, alwaysDown } = providerUtils.getSunTimes(date, 67.8558, 20.2253);

			expect(providerUtils.isDayTime(date, sunrise, sunset, alwaysDown)).toBe(false);
		});

		it("should return true during polar day, also at midnight", () => {
			const date = new Date("2026-06-21T22:00:00Z");
			const { sunrise, sunset, alwaysDown } = providerUtils.getSunTimes(date, 67.8558, 20.2253);

			expect(providerUtils.isDayTime(date, sunrise, sunset, alwaysDown)).toBe(true);
		});
	});

	describe("formatTimezoneOffset", () => {
		it("should format positive offsets correctly", () => {
			expect(providerUtils.formatTimezoneOffset(60)).toBe("+01:00");
			expect(providerUtils.formatTimezoneOffset(120)).toBe("+02:00");
			expect(providerUtils.formatTimezoneOffset(330)).toBe("+05:30"); // India
		});

		it("should format negative offsets correctly", () => {
			expect(providerUtils.formatTimezoneOffset(-300)).toBe("-05:00"); // EST
			expect(providerUtils.formatTimezoneOffset(-480)).toBe("-08:00"); // PST
		});

		it("should format zero offset correctly", () => {
			expect(providerUtils.formatTimezoneOffset(0)).toBe("+00:00");
		});

		it("should pad single digits with zero", () => {
			expect(providerUtils.formatTimezoneOffset(5)).toBe("+00:05");
			expect(providerUtils.formatTimezoneOffset(-5)).toBe("-00:05");
		});
	});

	describe("getDateString", () => {
		it("should format date as YYYY-MM-DD (local time)", () => {
			const date = new Date(2026, 1, 2, 12, 34, 56); // Feb 2, 2026 (month is 0-indexed)
			expect(providerUtils.getDateString(date)).toBe("2026-02-02");
		});

		it("should handle single-digit months and days correctly", () => {
			const date = new Date(2026, 0, 5, 12, 0, 0); // Jan 5, 2026
			expect(providerUtils.getDateString(date)).toBe("2026-01-05");
		});

		it("should handle end of year", () => {
			const date = new Date(2025, 11, 31, 23, 59, 59); // Dec 31, 2025
			expect(providerUtils.getDateString(date)).toBe("2025-12-31");
		});
	});

	describe("cardinalToDegrees", () => {
		it("should convert cardinal directions to degrees", () => {
			expect(providerUtils.cardinalToDegrees("N")).toBe(0);
			expect(providerUtils.cardinalToDegrees("NNE")).toBe(22.5);
			expect(providerUtils.cardinalToDegrees("SW")).toBe(225);
		});

		it("should return null for unknown directions", () => {
			expect(providerUtils.cardinalToDegrees("")).toBeNull();
			expect(providerUtils.cardinalToDegrees("XYZ")).toBeNull();
			// Inherited Object.prototype members are not directions and must
			// not leak into the numeric windFromDirection field.
			expect(providerUtils.cardinalToDegrees("constructor")).toBeNull();
			expect(providerUtils.cardinalToDegrees("toString")).toBeNull();
			expect(providerUtils.cardinalToDegrees("__proto__")).toBeNull();
		});

		it("should accept lowercase and padded directions from providers", () => {
			expect(providerUtils.cardinalToDegrees("nne")).toBe(22.5);
			expect(providerUtils.cardinalToDegrees(" sw ")).toBe(225);
		});
	});
});
