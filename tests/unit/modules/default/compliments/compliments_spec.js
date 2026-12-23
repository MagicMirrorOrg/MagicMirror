import { Cron } from "croner";
import moment from "moment";
import defaults from "../../../../../js/defaults.mjs";

describe("Compliments module", () => {
	let complimentsModule;

	beforeEach(async () => {
		// Mock global dependencies
		global.Module = {
			register: vi.fn((name, moduleDefinition) => {
				complimentsModule = moduleDefinition;
			})
		};
		global.Log = {
			info: vi.fn(),
			warn: vi.fn(),
			error: vi.fn()
		};
		global.Cron = vi.fn();

		// Load the module
		await import(`../../../../../${defaults.defaultModulesDir}/compliments/compliments.js`);
		complimentsModule.config = { ...complimentsModule.defaults };
		complimentsModule.name = "compliments";
		complimentsModule.file = vi.fn((path) => `http://localhost:8080/${defaults.defaultModulesDir}/compliments/${path}`);
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	describe("loadComplimentFile", () => {
		describe("HTTP error handling", () => {
			it("should return null and log error on HTTP 404", async () => {
				complimentsModule.config.remoteFile = "http://example.com/missing.json";

				global.fetch = vi.fn(() => Promise.resolve({
					ok: false,
					status: 404,
					statusText: "Not Found"
				}));

				const result = await complimentsModule.loadComplimentFile();

				expect(result).toBeNull();
				expect(Log.error).toHaveBeenCalledWith("[compliments] HTTP error: 404 Not Found");
			});

			it("should return null and log error on HTTP 500", async () => {
				complimentsModule.config.remoteFile = "http://example.com/error.json";

				global.fetch = vi.fn(() => Promise.resolve({
					ok: false,
					status: 500,
					statusText: "Internal Server Error"
				}));

				const result = await complimentsModule.loadComplimentFile();

				expect(result).toBeNull();
				expect(Log.error).toHaveBeenCalledWith("[compliments] HTTP error: 500 Internal Server Error");
			});

			it("should return content on successful HTTP 200", async () => {
				complimentsModule.config.remoteFile = "http://example.com/compliments.json";
				const expectedContent = "{\"anytime\":[\"Test compliment\"]}";

				global.fetch = vi.fn(() => Promise.resolve({
					ok: true,
					status: 200,
					text: () => Promise.resolve(expectedContent)
				}));

				const result = await complimentsModule.loadComplimentFile();

				expect(result).toBe(expectedContent);
				expect(Log.error).not.toHaveBeenCalled();
			});
		});

		describe("Cache-busting with query parameters", () => {
			beforeEach(() => {
				vi.useFakeTimers();
				vi.setSystemTime(new Date("2025-01-01T12:00:00.000Z"));
			});

			afterEach(() => {
				vi.useRealTimers();
			});

			it("should add cache-busting parameter to URL without query params", async () => {
				complimentsModule.config.remoteFile = "http://example.com/compliments.json";
				complimentsModule.config.remoteFileRefreshInterval = 60000;

				global.fetch = vi.fn(() => Promise.resolve({
					ok: true,
					text: () => Promise.resolve("{}")
				}));

				await complimentsModule.loadComplimentFile();

				expect(fetch).toHaveBeenCalledWith(expect.stringContaining("?dummy=1735732800000"));
			});

			it("should add cache-busting parameter to URL with existing query params", async () => {
				complimentsModule.config.remoteFile = "http://example.com/compliments.json?lang=en";
				complimentsModule.config.remoteFileRefreshInterval = 60000;

				global.fetch = vi.fn(() => Promise.resolve({
					ok: true,
					text: () => Promise.resolve("{}")
				}));

				await complimentsModule.loadComplimentFile();

				const calledUrl = fetch.mock.calls[0][0];
				expect(calledUrl).toContain("lang=en");
				expect(calledUrl).toContain("&dummy=1735732800000");
				expect(calledUrl).not.toContain("?dummy=");
			});

			it("should not add cache-busting parameter when remoteFileRefreshInterval is 0", async () => {
				complimentsModule.config.remoteFile = "http://example.com/compliments.json";
				complimentsModule.config.remoteFileRefreshInterval = 0;

				global.fetch = vi.fn(() => Promise.resolve({
					ok: true,
					text: () => Promise.resolve("{}")
				}));

				await complimentsModule.loadComplimentFile();

				expect(fetch).toHaveBeenCalledWith("http://example.com/compliments.json");
			});

			it("should not add cache-busting parameter to local files", async () => {
				complimentsModule.config.remoteFile = "compliments.json";
				complimentsModule.config.remoteFileRefreshInterval = 60000;

				global.fetch = vi.fn(() => Promise.resolve({
					ok: true,
					text: () => Promise.resolve("{}")
				}));

				await complimentsModule.loadComplimentFile();

				const calledUrl = fetch.mock.calls[0][0];
				expect(calledUrl).toBe("http://localhost:8080/defaultmodules/compliments/compliments.json");
				expect(calledUrl).not.toContain("dummy=");
			});
		});
	});

	describe("start with an unavailable remoteFile", () => {
		beforeEach(() => {
			vi.useFakeTimers();
			global.moment = moment;
			complimentsModule.config.remoteFile = "http://example.com/compliments.json";
			complimentsModule.updateDom = vi.fn();
		});

		afterEach(() => {
			vi.useRealTimers();
		});

		it.each([
			["the request fails", () => Promise.reject(new Error("offline"))],
			["the server returns an error", () => Promise.resolve({ ok: false, status: 503, statusText: "Service Unavailable" })],
			["the file is not valid JSON", () => Promise.resolve({ ok: true, text: () => Promise.resolve("<html></html>") })]
		])("should keep the configured compliments and keep updating when %s", async (reason, fetchMock) => {
			global.fetch = vi.fn(fetchMock);

			await complimentsModule.start();

			expect(complimentsModule.config.compliments).toEqual(complimentsModule.defaults.compliments);
			expect(complimentsModule.getRandomCompliment()).not.toBe("");

			complimentsModule.updateDom.mockClear();
			vi.advanceTimersByTime(complimentsModule.config.updateInterval + 60 * 1000);
			expect(complimentsModule.updateDom).toHaveBeenCalled();
		});

		it("should use the remote compliments once a later refresh succeeds", async () => {
			complimentsModule.config.remoteFileRefreshInterval = complimentsModule.refreshMinimumDelay;
			global.window = {};
			global.fetch = vi.fn()
				.mockRejectedValueOnce(new Error("offline"))
				.mockResolvedValue({ ok: true, text: () => Promise.resolve("{\"anytime\":[\"Remote compliment\"]}") });

			await complimentsModule.start();
			await vi.advanceTimersByTimeAsync(complimentsModule.refreshMinimumDelay);

			expect(complimentsModule.compliments_new).toEqual({ anytime: ["Remote compliment"] });
			delete global.window;
		});
	});

	describe("complimentArray", () => {
		beforeEach(() => {
			global.moment = moment;
			global.Cron = Cron;
			vi.useFakeTimers();
			// Wednesday, 8 January 2025, 08:00 local time
			vi.setSystemTime(new Date(2025, 0, 8, 8, 0, 0));
		});

		afterEach(() => {
			vi.useRealTimers();
		});

		it.each([
			"* 8 * * MON,WED,FRI",
			"* 8 * * 1-3,5",
			"* 8 1-3,8 * *",
			"* 8 * JAN,JUL *"
		])("should use a cron entry with a list of values: %s", (entry) => {
			complimentsModule.config.compliments = { anytime: ["anytime"], [entry]: ["cron"] };

			expect(complimentsModule.complimentArray()).toContain("cron");
			expect(Log.error).not.toHaveBeenCalled();
		});

		it("should reject a cron entry with an empty list value", () => {
			const entry = "* 8 * * MON,,FRI";
			complimentsModule.config.compliments = { anytime: ["anytime"], [entry]: ["cron"] };

			expect(complimentsModule.complimentArray()).not.toContain("cron");
			expect(Log.error).toHaveBeenCalledWith(`[compliments] cron syntax invalid=${JSON.stringify(entry)}`);
		});
	});

	describe("getRandomCompliment", () => {
		it("should cycle through the compliments in order when random is false", () => {
			complimentsModule.config.random = false;
			complimentsModule.lastIndexUsed = -1;
			complimentsModule.complimentArray = vi.fn(() => ["first", "second", "third"]);

			const shown = Array.from({ length: 7 }, () => complimentsModule.getRandomCompliment());

			expect(shown).toEqual(["first", "second", "third", "first", "second", "third", "first"]);
		});
	});
});
