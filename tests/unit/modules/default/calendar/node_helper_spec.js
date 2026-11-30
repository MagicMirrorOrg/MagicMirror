import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("node_helper", () => ({
	default: { create: (definition) => definition }
}));

vi.mock("logger", () => ({
	default: { log: vi.fn(), warn: vi.fn(), error: vi.fn() }
}));

const fetchers = [];
vi.mock("../../../../../defaultmodules/calendar/calendarfetcher.js", () => ({
	CalendarFetcher: class {
		constructor (url) {
			this.url = url;
			fetchers.push(this);
		}

		onReceive () {}

		onError (callback) {
			this.errorCallback = callback;
		}

		fetchCalendar () {}

		isTransientError (errorInfo) {
			return errorInfo.transient === true;
		}
	}
}));

const { default: helper } = await import("../../../../../defaultmodules/calendar/node_helper.js");

const URL_A = "https://a.example/cal.ics";

beforeEach(() => {
	fetchers.length = 0;
	helper.fetchers = [];
	helper.sendSocketNotification = vi.fn();
});

describe("calendar node_helper errors", () => {
	it("addresses the malformed url error to the requesting module", () => {
		helper.createFetcher("not a url", 60000, [], 10, 365, null, false, false, "calendar_1");
		expect(helper.sendSocketNotification).toHaveBeenCalledWith("CALENDAR_ERROR", { id: "calendar_1", error_type: "MODULE_ERROR_MALFORMED_URL" });
	});

	it("addresses the missing fetcher error to the requesting module and calendar", () => {
		helper.socketNotificationReceived("FETCH_CALENDAR", { id: "calendar_1", url: URL_A });
		expect(helper.sendSocketNotification).toHaveBeenCalledWith("CALENDAR_ERROR", { id: "calendar_1", url: URL_A, error_type: "MODULE_ERROR_UNSPECIFIED" });
	});

	it("does not send transient fetch errors", () => {
		helper.createFetcher(URL_A, 60000, [], 10, 365, null, false, false, "calendar_1");
		fetchers[0].errorCallback(fetchers[0], { transient: true, translationKey: "MODULE_ERROR_NO_CONNECTION" });
		expect(helper.sendSocketNotification).not.toHaveBeenCalled();
	});

	it("sends persistent fetch errors with the calendar url", () => {
		helper.createFetcher(URL_A, 60000, [], 10, 365, null, false, false, "calendar_1");
		fetchers[0].errorCallback(fetchers[0], { transient: false, translationKey: "MODULE_ERROR_NO_CONNECTION" });
		expect(helper.sendSocketNotification).toHaveBeenCalledWith("CALENDAR_ERROR", { id: "calendar_1", url: URL_A, error_type: "MODULE_ERROR_NO_CONNECTION" });
	});
});
