import { createServer } from "node:http";
import { expect } from "playwright/test";
import * as helpers from "../helpers/global-setup.mjs";
import * as weatherFunc from "../helpers/weather-functions.mjs";
import currentData from "../../mocks/weather_owm_current.json" with { type: "json" };

describe("Weather module", () => {
	let page;

	afterAll(async () => {
		await weatherFunc.stopApplication();
	});

	it("loads weather through the helper using only server-owned configuration", async () => {
		const requests = [];
		const server = createServer((request, response) => {
			requests.push(request.url);
			response.writeHead(200, { "Content-Type": "application/json" });
			response.end(JSON.stringify(currentData));
		});
		await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

		try {
			const apiBase = `http://127.0.0.1:${server.address().port}/`;
			vi.stubEnv("WEATHER_TEST_API_BASE", apiBase);
			vi.stubEnv("SECRET_WEATHER_E2E", "weather-e2e-secret");
			vi.stubEnv("SECRET_WEATHER_E2E_SECOND", "weather-e2e-second-secret");
			await helpers.startApplication("tests/configs/modules/weather/currentweather_security.js");

			await helpers.getDocument();
			page = helpers.getPage();
			const temperatures = page.locator(".weather .large span.bright.light");
			await expect(temperatures).toHaveCount(2);
			await expect(temperatures.nth(0)).toHaveText("-0.3°");
			await expect(temperatures.nth(1)).toHaveText("-0.3°");
			expect(requests).toHaveLength(2);
			const requestUrls = requests.map((request) => new URL(request, apiBase));
			expect(requestUrls.every((url) => url.pathname === "/2.5/weather")).toBe(true);
			expect(Object.fromEntries(requestUrls.map((url) => [url.searchParams.get("lat"), url.searchParams.get("APPID")]))).toEqual({
				48.14: "weather-e2e-secret",
				51.5: "weather-e2e-second-secret"
			});

			const result = await page.evaluate(async () => {
				const modules = MM.getModules().filter((module) => module.name === "weather");
				const weather = modules[0];
				const received = [];
				const socket = weather.socket().socket;
				const initialized = new Promise((resolve, reject) => {
					const timeout = setTimeout(() => reject(new Error("Weather initialization timed out")), 5000);
					socket.onAny((notification, payload) => {
						received.push([notification, payload]);
						if (notification === "WEATHER_INITIALIZED") {
							clearTimeout(timeout);
							resolve();
						}
					});
				});
				weather.sendSocketNotification("INIT_WEATHER", { instanceId: weather.instanceId, apiBase: "http://127.0.0.1:1/" });
				weather.sendSocketNotification("INIT_WEATHER", "**SECRET_WEATHER_E2E**");
				weather.sendSocketNotification("INIT_WEATHER", weather.instanceId);
				await initialized;
				return { apiKeys: modules.map((module) => module.config.apiKey), received };
			});
			expect(result.apiKeys).toEqual(["**SECRET_WEATHER_E2E**", "**SECRET_WEATHER_E2E_SECOND**"]);
			expect(JSON.stringify(result.received)).not.toContain("weather-e2e-secret");
			expect(JSON.stringify(result.received)).not.toContain("weather-e2e-second-secret");
			expect(requests).toHaveLength(2);
		} finally {
			await weatherFunc.stopApplication();
			vi.unstubAllEnvs();
			await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
		}
	});

	describe("Current weather", () => {
		describe("Default configuration", () => {
			beforeAll(async () => {
				await weatherFunc.startApplication("tests/configs/modules/weather/currentweather_default.js", "weather_onecall_current.json");
				page = helpers.getPage();
			});

			it("should render wind speed and wind direction", async () => {
				await expect(page.locator(".weather .normal.medium span:nth-child(2)")).toHaveText("12 WSW");
			});

			it("should render temperature with icon", async () => {
				await expect(page.locator(".weather .large span.light.bright")).toHaveText("1.5°");
				await expect(page.locator(".weather .large span.weathericon")).toBeVisible();
			});

			it("should render feels like temperature", async () => {
				// Template contains &nbsp; which renders as \xa0
				await expect(page.locator(".weather .normal.medium.feelslike span.dimmed")).toHaveText("93.7\xa0 Feels like -5.6°");
			});

			it("should render humidity next to feels-like", async () => {
				await expect(page.locator(".weather .normal.medium.feelslike span.dimmed .humidity")).toHaveText("93.7");
			});
		});
	});

	describe("Compliments Integration", () => {
		beforeAll(async () => {
			await weatherFunc.startApplication("tests/configs/modules/weather/currentweather_compliments.js", "weather_onecall_current.json");
			page = helpers.getPage();
		});

		it("should render a compliment based on the current weather", async () => {
			const compliment = page.locator(".compliments .module-content span");
			await compliment.waitFor({ state: "visible" });
			await expect(compliment).toHaveText("snow");
		});
	});

	describe("Configuration Options", () => {
		beforeAll(async () => {
			await weatherFunc.startApplication("tests/configs/modules/weather/currentweather_options.js", "weather_onecall_current.json");
			page = helpers.getPage();
		});

		it("should render windUnits in beaufort", async () => {
			await expect(page.locator(".weather .normal.medium span:nth-child(2)")).toHaveText("6");
		});

		it("should render windDirection with an arrow", async () => {
			const arrow = page.locator(".weather .normal.medium sup i.fa-long-arrow-alt-down");
			await expect(arrow).toHaveAttribute("style", "transform:rotate(250deg)");
		});

		it("should render humidity next to wind", async () => {
			await expect(page.locator(".weather .normal.medium .humidity")).toHaveText("93.7");
		});

		it("should render degreeLabel for temp", async () => {
			await expect(page.locator(".weather .large span.bright.light")).toHaveText("1°C");
		});

		it("should render degreeLabel for feels like", async () => {
			await expect(page.locator(".weather .normal.medium.feelslike span.dimmed")).toHaveText("Feels like -6°C");
		});
	});

	describe("Current weather with imperial units", () => {
		beforeAll(async () => {
			await weatherFunc.startApplication("tests/configs/modules/weather/currentweather_units.js", "weather_onecall_current.json");
			page = helpers.getPage();
		});

		it("should render wind in imperial units", async () => {
			await expect(page.locator(".weather .normal.medium span:nth-child(2)")).toHaveText("26 WSW");
		});

		it("should render temperatures in fahrenheit", async () => {
			await expect(page.locator(".weather .large span.bright.light")).toHaveText("34,7°");
		});

		it("should render 'feels like' in fahrenheit", async () => {
			await expect(page.locator(".weather .normal.medium.feelslike span.dimmed")).toHaveText("Feels like 21,9°");
		});
	});
});
