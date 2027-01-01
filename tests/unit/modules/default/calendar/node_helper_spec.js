import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("node_helper", () => ({
	default: { create: (definition) => definition }
}));

vi.mock("logger", () => ({
	default: { log: vi.fn(), warn: vi.fn(), error: vi.fn() }
}));

const fetchers = [];
vi.mock("../../../../../defaultmodules/calendar/calendarfetcher.js", () => ({
	CalendarFetcher: class {
		constructor (url, interval, excludedEvents, maximumEntries, maximumNumberOfDays, auth) {
			this.url = url;
			this.auth = auth;
			this.events = [];
			fetchers.push(this);
		}

		onReceive (callback) {
			this.receiveCallback = callback;
		}

		onError (callback) {
			this.errorCallback = callback;
		}

		fetchCalendar = vi.fn();

		shouldRefetch = vi.fn(() => false);

		isTransientError (errorInfo) {
			return errorInfo.transient === true;
		}
	}
}));

const { default: helper } = await import("../../../../../defaultmodules/calendar/node_helper.js");

const URL_A = "https://a.example/cal.ics";
const originalConfig = global.config;
const originalRedactedConfig = global.configRedacted;

beforeEach(() => {
	global.config = { cors: "disabled", modulePositions: [], modules: [] };
	global.configRedacted = { modules: [] };
	fetchers.length = 0;
	helper.name = "calendar";
	helper.start();
	helper.sendSocketNotification = vi.fn();
});

afterEach(() => {
	vi.unstubAllEnvs();
	global.config = originalConfig;
	global.configRedacted = originalRedactedConfig;
});

const configureCalendars = (...calendars) => {
	const modules = [{ module: "calendar", config: { calendars } }];
	global.config.modules = modules;
	global.configRedacted.modules = modules;
};

describe("calendar node_helper", () => {
	it("uses server configuration and broadcasts only calendar IDs", () => {
		vi.stubEnv("SECRET_CALENDAR", "private-value");
		global.config.modules = [{ module: "calendar", config: { calendars: [{ url: `${URL_A}?key=private-value` }] } }];
		global.configRedacted.modules = [{ module: "calendar", config: { calendars: [{ url: `${URL_A}?key=**SECRET_CALENDAR**` }] } }];

		helper.socketNotificationReceived("ADD_CALENDAR", { url: "https://attacker.example/cal.ics" });
		helper.socketNotificationReceived("GET_CALENDARS");
		fetchers[0].receiveCallback(fetchers[0]);

		expect(fetchers.map((fetcher) => fetcher.url)).toEqual([`${URL_A}?key=private-value`]);
		expect(helper.sendSocketNotification).toHaveBeenCalledWith("CALENDAR_EVENTS", {
			calendarId: "0:0",
			events: [],
			checksum: expect.any(Number)
		});
		expect(JSON.stringify(helper.sendSocketNotification.mock.calls)).not.toContain("private-value");
	});

	it("addresses the malformed url error to the requesting calendar", () => {
		configureCalendars({ url: "not a url" });
		helper.socketNotificationReceived("GET_CALENDARS");
		expect(helper.sendSocketNotification).toHaveBeenCalledWith("CALENDAR_ERROR", { calendarId: "0:0", error_type: "MODULE_ERROR_MALFORMED_URL" });
	});

	it("addresses the missing fetcher error to the requesting calendar", () => {
		helper.socketNotificationReceived("FETCH_CALENDAR", "0:0");
		expect(helper.sendSocketNotification).toHaveBeenCalledWith("CALENDAR_ERROR", { calendarId: "0:0", error_type: "MODULE_ERROR_UNSPECIFIED" });
	});

	it("does not send transient fetch errors", () => {
		configureCalendars({ url: URL_A });
		helper.socketNotificationReceived("GET_CALENDARS");
		fetchers[0].errorCallback(fetchers[0], { transient: true, translationKey: "MODULE_ERROR_NO_CONNECTION" });
		expect(helper.sendSocketNotification).not.toHaveBeenCalled();
	});

	it("replays only real outcomes and refetches stale sources", () => {
		configureCalendars({ url: URL_A });
		helper.socketNotificationReceived("GET_CALENDARS");
		const [fetcher] = fetchers;
		fetcher.shouldRefetch.mockReturnValue(true);
		helper.socketNotificationReceived("GET_CALENDARS");
		expect(helper.sendSocketNotification).not.toHaveBeenCalled();
		expect(fetcher.fetchCalendar).toHaveBeenCalledTimes(1);

		fetcher.receiveCallback(fetcher);
		const snapshot = helper.sendSocketNotification.mock.lastCall;
		helper.sendSocketNotification.mockClear();
		fetcher.errorCallback(fetcher, { transient: false, translationKey: "MODULE_ERROR_NO_CONNECTION" });
		helper.socketNotificationReceived("GET_CALENDARS");
		helper.socketNotificationReceived("GET_CALENDARS");
		const error = ["CALENDAR_ERROR", { calendarId: "0:0", error_type: "MODULE_ERROR_NO_CONNECTION" }];
		expect(helper.sendSocketNotification.mock.calls).toEqual([error, error, error]);
		expect(fetcher.fetchCalendar).toHaveBeenCalledTimes(2);

		fetcher.receiveCallback(fetcher);
		helper.socketNotificationReceived("GET_CALENDARS");
		expect(helper.sendSocketNotification.mock.calls.slice(3)).toEqual([snapshot, snapshot]);
	});

	it("publishes one ID per normalized source and accepts refresh aliases", () => {
		const legacyAuth = { user: "legacy-user", pass: "legacy-pass" };
		configureCalendars({ url: URL_A.replace("https://", "webcal://"), ...legacyAuth, auth: { method: "bearer" } }, { url: URL_A.replace("https://", "http://") });
		helper.socketNotificationReceived("GET_CALENDARS");
		expect(fetchers).toHaveLength(1);
		const [fetcher] = fetchers;
		expect(fetcher.auth).toEqual(legacyAuth);
		fetcher.receiveCallback(fetcher);
		expect(helper.sendSocketNotification.mock.calls).toEqual([["CALENDAR_EVENTS", { calendarId: "0:0", events: [], checksum: expect.any(Number) }]]);
		helper.socketNotificationReceived("FETCH_CALENDAR", "0:1");
		expect(fetcher.fetchCalendar).toHaveBeenCalledTimes(2);
	});
});
