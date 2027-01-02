import WeatherUtils from "../../../../../defaultmodules/weather/weatherutils.mjs";

describe("Weather utils tests", () => {
	describe("temperature conversion to imperial", () => {
		it("should convert temp correctly from Celsius to Celsius", () => {
			expect(Math.round(WeatherUtils.convertTemp(10, "metric"))).toBe(10);
		});

		it("should convert temp correctly from Celsius to Fahrenheit", () => {
			expect(Math.round(WeatherUtils.convertTemp(10, "imperial"))).toBe(50);
		});

		it("should convert temp correctly from Fahrenheit to Celsius", () => {
			expect(Math.round(WeatherUtils.convertTempToMetric(10))).toBe(-12);
		});
	});

	describe("windspeed conversion to beaufort", () => {
		it("should convert windspeed correctly from mps to beaufort", () => {
			expect(Math.round(WeatherUtils.convertWind(5, "beaufort"))).toBe(3);
			expect(Math.round(WeatherUtils.convertWind(300, "beaufort"))).toBe(12);
		});

		it("should convert windspeed correctly from mps to mps", () => {
			expect(WeatherUtils.convertWind(11.75, "FOOBAR")).toBe(11.75);
		});

		it("should convert windspeed correctly from mps to kmh", () => {
			expect(Math.round(WeatherUtils.convertWind(11.75, "kmh"))).toBe(42);
		});

		it("should convert windspeed correctly from mps to knots", () => {
			expect(Math.round(WeatherUtils.convertWind(10, "knots"))).toBe(19);
		});

		it("should convert windspeed correctly from mph to mps", () => {
			expect(Math.round(WeatherUtils.convertWindToMetric(93.951324266285))).toBe(42);
		});

		it("should convert windspeed correctly from kmh to mps", () => {
			expect(Math.round(WeatherUtils.convertWindToMs(151.2))).toBe(42);
		});
	});

	describe("wind direction conversion", () => {
		it("should convert wind direction correctly from cardinal to value", () => {
			expect(WeatherUtils.convertWindDirection("SSE")).toBe(157);
			expect(WeatherUtils.convertWindDirection("XXX")).toBeNull();
		});
	});

	describe("feelsLike calculation", () => {
		it("should return a calculated feelsLike info (negative value)", () => {
			expect(WeatherUtils.calculateFeelsLike(0, 20, 40)).toBe(-9.397005931555448);
		});

		it("should return a calculated feelsLike info (positive value)", () => {
			expect(WeatherUtils.calculateFeelsLike(30, 0, 60)).toBe(32.832032277777756);
		});

		it("should apply the low humidity heat index adjustment", () => {
			// Reference values: MetPy heat_index (NWS Rothfusz regression with the RH < 13% adjustment)
			expect(WeatherUtils.calculateFeelsLike(35, 0, 10)).toBeCloseTo(31.9164, 4);
			expect(WeatherUtils.calculateFeelsLike(35, 0, 5)).toBeCloseTo(31.2093, 4);
			expect(WeatherUtils.calculateFeelsLike(38, 0, 8)).toBeCloseTo(34.3229, 4);
		});
	});

	describe("precipitationUnit conversion", () => {
		it("should keep value and unit if outputUnit is undefined", () => {
			const values = [1, 2];
			const units = ["mm", "cm"];

			for (let i = 0; i < values.length; i++) {
				const result = WeatherUtils.convertPrecipitationUnit(values[i], units[i], undefined);
				expect(result).toBe(`${values[i].toFixed(2)} ${units[i]}`);
			}
		});

		it("should keep value and unit if outputUnit is metric", () => {
			const values = [1, 2];
			const units = ["mm", "cm"];

			for (let i = 0; i < values.length; i++) {
				const result = WeatherUtils.convertPrecipitationUnit(values[i], units[i], "metric");
				expect(result).toBe(`${values[i].toFixed(2)} ${units[i]}`);
			}
		});

		it("should use mm unit if input unit is undefined", () => {
			const values = [1, 2];

			for (let i = 0; i < values.length; i++) {
				const result = WeatherUtils.convertPrecipitationUnit(values[i], undefined, "metric");
				expect(result).toBe(`${values[i].toFixed(2)} mm`);
			}
		});

		it("should convert value and unit if outputUnit is imperial", () => {
			const values = [1, 2];
			const units = ["mm", "cm"];
			const expectedValues = [0.04, 0.79];

			for (let i = 0; i < values.length; i++) {
				const result = WeatherUtils.convertPrecipitationUnit(values[i], units[i], "imperial");
				expect(result).toBe(`${expectedValues[i]} in`);
			}
		});

		it("should round percentage values regardless of output units", () => {
			const values = [0.1, 2.22, 9.999];
			const output = [undefined, "imperial", "metric"];
			const result = ["0 %", "2 %", "10 %"];

			for (let i = 0; i < values.length; i++) {
				expect(WeatherUtils.convertPrecipitationUnit(values[i], "%", output[i])).toBe(result[i]);
			}
		});
	});

	describe("convertWeatherObjectToImperial", () => {
		it("should return null for null or empty input", () => {
			expect(WeatherUtils.convertWeatherObjectToImperial(null)).toBeNull();
			expect(WeatherUtils.convertWeatherObjectToImperial({})).toBeNull();
		});

		it("should convert 0°C correctly to 32°F", () => {
			const result = WeatherUtils.convertWeatherObjectToImperial({ temperature: 0 });
			expect(result.temperature).toBe(32);
		});

		it("should convert all temperature fields", () => {
			const result = WeatherUtils.convertWeatherObjectToImperial({
				temperature: 0,
				feelsLikeTemp: 0,
				minTemperature: -10,
				maxTemperature: 10
			});
			expect(result.temperature).toBe(32);
			expect(result.feelsLikeTemp).toBe(32);
			expect(result.minTemperature).toBe(14);
			expect(result.maxTemperature).toBe(50);
		});

		it("should convert windSpeed correctly", () => {
			const result = WeatherUtils.convertWeatherObjectToImperial({ windSpeed: 10 });
			expect(result.windSpeed).toBeCloseTo(22.369, 2);
		});

		it.each([
			[25.4, "mm", 1],
			[2.54, "cm", 1],
			[25.4, null, 1],
			[25.4, undefined, 1],
			[0, "mm", 0]
		])("should label %s %s as inches after conversion", (amount, units, expected) => {
			const input = { precipitationAmount: amount, precipitationUnits: units, precipitationProbability: 40 };
			const result = WeatherUtils.convertWeatherObjectToImperial(input);

			expect(result.precipitationAmount).toBeCloseTo(expected, 5);
			expect(result.precipitationUnits).toBe("in");
			expect(result.precipitationProbability).toBe(40);
			expect(input.precipitationAmount).toBe(amount);
			expect(input.precipitationUnits).toBe(units);
		});

		it.each([null, undefined])("should preserve units when precipitation is %s", (amount) => {
			const result = WeatherUtils.convertWeatherObjectToImperial({ precipitationAmount: amount, precipitationUnits: "mm" });

			expect(result.precipitationAmount).toBe(amount);
			expect(result.precipitationUnits).toBe("mm");
		});

		it("should not modify properties that are not present", () => {
			const result = WeatherUtils.convertWeatherObjectToImperial({ temperature: 20 });
			expect("windSpeed" in result).toBe(false);
			expect("feelsLikeTemp" in result).toBe(false);
		});

		it("should keep missing (null) values as null", () => {
			const result = WeatherUtils.convertWeatherObjectToImperial({
				temperature: 20,
				feelsLikeTemp: null,
				minTemperature: null,
				maxTemperature: null,
				precipitationAmount: null,
				windSpeed: null
			});
			expect(result.temperature).toBe(68);
			expect(result.feelsLikeTemp).toBeNull();
			expect(result.minTemperature).toBeNull();
			expect(result.maxTemperature).toBeNull();
			expect(result.precipitationAmount).toBeNull();
			expect(result.windSpeed).toBeNull();
		});

		it("should not mutate the original object", () => {
			const input = { temperature: 20 };
			WeatherUtils.convertWeatherObjectToImperial(input);
			expect(input.temperature).toBe(20);
		});
	});
});
