import { afterEach, describe, expect, it, vi } from "vitest";
import { async as icalAsync } from "node-ical";
import moment from "moment-timezone";

globalThis.moment = moment;
const { CalendarFetcherUtils } = await import("../../../../../defaultmodules/calendar/calendarfetcherutils.js");
const { CalendarFetcher } = await import("../../../../../defaultmodules/calendar/calendarfetcher.js");

const makeFetcher = (options = {}) => new CalendarFetcher(
	options.url ?? "http://test.example.com/cal.ics",
	options.reloadInterval ?? 60000,
	options.excludedEvents ?? [],
	options.maximumEntries ?? 10,
	options.maximumNumberOfDays ?? 365,
	options.auth ?? null,
	options.includePastEvents ?? false,
	options.selfSignedCert ?? false,
	options.hideEventsDeclinedBy ?? []
);

// Triggers a fetch and resolves once the fetcher finishes (success or error).
// On error, resolves with the errorInfo object so tests can inspect it.
const emitResponse = (fetcher, response) => new Promise((resolve) => {
	fetcher.onReceive(resolve);
	fetcher.onError((_, errorInfo) => resolve(errorInfo));
	fetcher.httpFetcher.emit("response", response);
});

const futureEventICS = () => {
	const start = moment().add(1, "hour");
	const end = moment().add(2, "hours");
	return [
		"BEGIN:VCALENDAR",
		"BEGIN:VEVENT",
		`DTSTART:${start.utc().format("YYYYMMDDTHHmmss")}Z`,
		`DTEND:${end.utc().format("YYYYMMDDTHHmmss")}Z`,
		"UID:future-1@test",
		"SUMMARY:Future Event",
		"END:VEVENT",
		"END:VCALENDAR"
	].join("\r\n");
};

describe("CalendarFetcher", () => {
	afterEach(() => {
		vi.restoreAllMocks();
		vi.useRealTimers();
	});

	describe("304 handling", () => {
		it("keeps previously fetched events when a 304 Not Modified response arrives", async () => {
			const fetcher = makeFetcher();

			await emitResponse(fetcher, new Response(futureEventICS(), { status: 200 }));
			expect(fetcher.events).toHaveLength(1);

			// 304 Not Modified has an empty body: events must be preserved
			await emitResponse(fetcher, new Response(null, { status: 304 }));
			expect(fetcher.events).toHaveLength(1);
		});
	});

	describe("hideEventsDeclinedBy", () => {
		it("passes the configured addresses through to event filtering", async () => {
			const declinedICS = futureEventICS().replace(
				"SUMMARY:Future Event",
				"SUMMARY:Future Event\r\nATTENDEE;PARTSTAT=DECLINED;CN=me@example.com:mailto:me@example.com"
			);

			const showing = makeFetcher();
			await emitResponse(showing, new Response(declinedICS, { status: 200 }));
			expect(showing.events).toHaveLength(1);

			const hiding = makeFetcher({ hideEventsDeclinedBy: ["me@example.com"] });
			await emitResponse(hiding, new Response(declinedICS, { status: 200 }));
			expect(hiding.events).toHaveLength(0);
		});
	});

	describe("error handling", () => {
		it("forwards HTTP fetch errors to onError callback", () => {
			const fetcher = makeFetcher();
			const onError = vi.fn();
			const errorInfo = { errorType: "NETWORK_ERROR", message: "boom" };

			fetcher.onError(onError);
			fetcher.httpFetcher.emit("error", errorInfo);

			expect(onError).toHaveBeenCalledWith(fetcher, errorInfo);
		});

		it("keeps existing events and reports PARSE_ERROR when parsing fails", async () => {
			const fetcher = makeFetcher();

			await emitResponse(fetcher, new Response(futureEventICS(), { status: 200 }));
			expect(fetcher.events).toHaveLength(1);

			vi.spyOn(icalAsync, "parseICS").mockRejectedValueOnce(new Error("invalid ics"));
			const error = await emitResponse(fetcher, new Response("BROKEN", { status: 200 }));

			expect(fetcher.events).toHaveLength(1);
			expect(error).toMatchObject({
				errorType: "PARSE_ERROR",
				translationKey: "MODULE_ERROR_UNSPECIFIED",
				url: "http://test.example.com/cal.ics"
			});
		});
	});

	describe("delegation and refetch", () => {
		it("delegates fetchCalendar to HTTPFetcher.startPeriodicFetch", () => {
			const fetcher = makeFetcher();
			const startSpy = vi.spyOn(fetcher.httpFetcher, "startPeriodicFetch");

			fetcher.fetchCalendar();

			expect(startSpy).toHaveBeenCalledTimes(1);
		});

		it("shouldRefetch respects reload interval boundaries", () => {
			vi.useFakeTimers({ toFake: ["Date"] });
			vi.setSystemTime(new Date("2026-12-09T10:00:00Z"));
			const fetcher = makeFetcher();

			expect(fetcher.shouldRefetch()).toBe(true);

			fetcher.lastFetch = Date.now();
			vi.advanceTimersByTime(59999);
			expect(fetcher.shouldRefetch()).toBe(false);

			vi.advanceTimersByTime(1);
			expect(fetcher.shouldRefetch()).toBe(true);
		});

		it("passes configured filter options to CalendarFetcherUtils.filterEvents", async () => {
			const excludedEvents = ["Do not show me"];
			const filterSpy = vi.spyOn(CalendarFetcherUtils, "filterEvents");
			const fetcher = makeFetcher({ excludedEvents, maximumEntries: 7, maximumNumberOfDays: 30, includePastEvents: true, hideEventsDeclinedBy: ["me@example.com"] });

			await emitResponse(fetcher, new Response(futureEventICS(), { status: 200 }));

			expect(filterSpy).toHaveBeenCalledWith(expect.any(Object), {
				excludedEvents,
				hideEventsDeclinedBy: ["me@example.com"],
				includePastEvents: true,
				maximumEntries: 7,
				maximumNumberOfDays: 30
			});
		});
	});
	describe("isTransientError", () => {
		it("treats network errors with retries left as transient", () => {
			expect(makeFetcher().isTransientError({ errorType: "NETWORK_ERROR", retryCount: 1 })).toBe(true);
		});

		it("treats network errors as persistent once retries are used up", () => {
			expect(makeFetcher().isTransientError({ errorType: "NETWORK_ERROR", retryCount: 3 })).toBe(false);
		});

		it("treats server errors with retries left as transient", () => {
			expect(makeFetcher().isTransientError({ errorType: "SERVER_ERROR", retryCount: 2 })).toBe(true);
		});

		it("never treats auth or parse errors as transient", () => {
			expect(makeFetcher().isTransientError({ errorType: "AUTH_FAILURE", retryCount: 0 })).toBe(false);
			expect(makeFetcher().isTransientError({ errorType: "PARSE_ERROR" })).toBe(false);
		});
	});
});
