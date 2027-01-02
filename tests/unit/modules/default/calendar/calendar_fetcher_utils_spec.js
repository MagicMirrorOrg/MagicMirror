import { describe, expect, it } from "vitest";
import { parseICS } from "node-ical";
import moment from "moment-timezone";
import { CalendarFetcherUtils } from "../../../../../defaultmodules/calendar/calendarfetcherutils.js";

describe("Calendar fetcher utils test", () => {
	const defaultConfig = {
		excludedEvents: [],
		includePastEvents: false,
		maximumEntries: 10,
		maximumNumberOfDays: 367
	};

	describe("filterEvents", () => {
		it("should return only ongoing and upcoming non full day events", () => {
			const minusOneHour = moment().subtract(1, "hours").toDate();
			const minusTwoHours = moment().subtract(2, "hours").toDate();
			const plusOneHour = moment().add(1, "hours").toDate();
			const plusTwoHours = moment().add(2, "hours").toDate();

			const filteredEvents = CalendarFetcherUtils.filterEvents(
				{
					pastEvent: { type: "VEVENT", start: minusTwoHours, end: minusOneHour, summary: "pastEvent" },
					ongoingEvent: { type: "VEVENT", start: minusOneHour, end: plusOneHour, summary: "ongoingEvent" },
					upcomingEvent: { type: "VEVENT", start: plusOneHour, end: plusTwoHours, summary: "upcomingEvent" }
				},
				defaultConfig
			);

			expect(filteredEvents).toHaveLength(2);
			expect(filteredEvents[0].title).toBe("ongoingEvent");
			expect(filteredEvents[1].title).toBe("upcomingEvent");
		});

		it("should tell events with and without a duration apart", () => {
			const plusOneHour = moment().add(1, "hours").toDate();
			const plusTwoHours = moment().add(2, "hours").toDate();

			const filteredEvents = CalendarFetcherUtils.filterEvents(
				{
					reminder: { type: "VEVENT", start: plusOneHour, end: plusOneHour, summary: "reminder" },
					meeting: { type: "VEVENT", start: plusOneHour, end: plusTwoHours, summary: "meeting" }
				},
				defaultConfig
			);

			expect(filteredEvents.map((event) => event.hasDuration)).toEqual([false, true]);
		});

		it("should return only ongoing and upcoming full day events", () => {
			const yesterday = moment().subtract(1, "days").startOf("day").toDate();
			const today = moment().startOf("day").toDate();
			const tomorrow = moment().add(1, "days").startOf("day").toDate();
			const dayAfterTomorrow = moment().add(2, "days").startOf("day").toDate();
			// Mark as DATE-only (full-day) events per ICS convention
			yesterday.dateOnly = true;
			today.dateOnly = true;
			tomorrow.dateOnly = true;
			dayAfterTomorrow.dateOnly = true;

			// ICS convention: DTEND for a full-day event is the exclusive next day
			const filteredEvents = CalendarFetcherUtils.filterEvents(
				{
					pastEvent: { type: "VEVENT", start: yesterday, end: today, summary: "pastEvent" },
					ongoingEvent: { type: "VEVENT", start: today, end: tomorrow, summary: "ongoingEvent" },
					upcomingEvent: { type: "VEVENT", start: tomorrow, end: dayAfterTomorrow, summary: "upcomingEvent" }
				},
				defaultConfig
			);

			expect(filteredEvents).toHaveLength(2);
			expect(filteredEvents[0].title).toBe("ongoingEvent");
			expect(filteredEvents[1].title).toBe("upcomingEvent");
		});

		it("should hide excluded event with 'until' when far away and show it when close", () => {
			// An event ending in 10 days with until='3 days' should be hidden now
			const farStart = moment().add(9, "days").toDate();
			const farEnd = moment().add(10, "days").toDate();
			// An event ending in 1 day with until='3 days' should be shown (within 3 days of end)
			const closeStart = moment().add(1, "hours").toDate();
			const closeEnd = moment().add(1, "days").toDate();

			const config = {
				...defaultConfig,
				excludedEvents: [{ filterBy: "Payment", until: "3 days" }]
			};

			const filteredEvents = CalendarFetcherUtils.filterEvents(
				{
					farPayment: { type: "VEVENT", start: farStart, end: farEnd, summary: "Payment due" },
					closePayment: { type: "VEVENT", start: closeStart, end: closeEnd, summary: "Payment reminder" },
					normalEvent: { type: "VEVENT", start: closeStart, end: closeEnd, summary: "Normal event" }
				},
				config
			);

			// farPayment should be hidden (now < endDate - 3 days)
			// closePayment should show (now >= endDate - 3 days)
			// normalEvent should show (not matched by filter)
			const titles = filteredEvents.map((e) => e.title);
			expect(titles).not.toContain("Payment due");
			expect(titles).toContain("Payment reminder");
			expect(titles).toContain("Normal event");
		});

		it("should fully exclude event when excludedEvents has no 'until'", () => {
			const start = moment().add(1, "hours").toDate();
			const end = moment().add(2, "hours").toDate();

			const config = {
				...defaultConfig,
				excludedEvents: ["Hidden"]
			};

			const filteredEvents = CalendarFetcherUtils.filterEvents(
				{
					hidden: { type: "VEVENT", start, end, summary: "Hidden event" },
					visible: { type: "VEVENT", start, end, summary: "Visible event" }
				},
				config
			);

			expect(filteredEvents).toHaveLength(1);
			expect(filteredEvents[0].title).toBe("Visible event");
		});

		it("should return the correct times when recurring events pass through daylight saving time", () => {
			const data = parseICS(`BEGIN:VEVENT
DTSTART;TZID=Europe/Amsterdam:20250311T090000
DTEND;TZID=Europe/Amsterdam:20250311T091500
RRULE:FREQ=WEEKLY;BYDAY=FR,MO,TH,TU,WE,SA,SU
DTSTAMP:20250531T091103Z
ORGANIZER;CN=test:mailto:test@test.com
UID:67e65a1d-b889-4451-8cab-5518cecb9c66
CREATED:20230111T114612Z
DESCRIPTION:Test
LAST-MODIFIED:20250528T071312Z
SEQUENCE:1
STATUS:CONFIRMED
SUMMARY:Test
TRANSP:OPAQUE
END:VEVENT`);

			const filteredEvents = CalendarFetcherUtils.filterEvents(data, defaultConfig);

			const januaryFirst = filteredEvents.filter((event) => moment(event.startDate, "x").format("MM-DD") === "01-01");
			const julyFirst = filteredEvents.filter((event) => moment(event.startDate, "x").format("MM-DD") === "07-01");

			const januaryMoment = moment(`${moment(januaryFirst[0].startDate, "x").format("YYYY")}-01-01T09:00:00`)
				.tz("Europe/Amsterdam", true) // Convert to Europe/Amsterdam timezone (see event ical) but keep 9 o'clock
				.tz(moment.tz.guess()); // Convert to guessed timezone as that is used in the filterEvents

			const julyMoment = moment(`${moment(julyFirst[0].startDate, "x").format("YYYY")}-07-01T09:00:00`)
				.tz("Europe/Amsterdam", true) // Convert to Europe/Amsterdam timezone (see event ical) but keep 9 o'clock
				.tz(moment.tz.guess()); // Convert to guessed timezone as that is used in the filterEvents

			expect(januaryFirst[0].startDate).toEqual(januaryMoment.format("x"));
			expect(julyFirst[0].startDate).toEqual(julyMoment.format("x"));
		});

		it("should return the correct moments based on the timezone given", () => {
			const data = parseICS(`BEGIN:VEVENT
DTSTART;TZID=Europe/Amsterdam:20250311T090000
DTEND;TZID=Europe/Amsterdam:20250311T091500
RRULE:FREQ=WEEKLY;BYDAY=FR,MO,TH,TU,WE,SA,SU
DTSTAMP:20250531T091103Z
UID:67e65a1d-b889-4451-8cab-5518cecb9c66
SUMMARY:Test
END:VEVENT`);

			const instances = CalendarFetcherUtils.expandRecurringEvent(data["67e65a1d-b889-4451-8cab-5518cecb9c66"], moment(), moment().add(365, "days"));

			const januaryFirst = instances.filter((i) => i.startMoment.format("MM-DD") === "01-01");
			const julyFirst = instances.filter((i) => i.startMoment.format("MM-DD") === "07-01");

			// The underlying timestamps must represent 09:00 Amsterdam time, regardless of local timezone
			expect(januaryFirst[0].startMoment.clone().tz("Europe/Amsterdam").toISOString(true)).toContain("09:00:00.000+01:00");
			expect(julyFirst[0].startMoment.clone().tz("Europe/Amsterdam").toISOString(true)).toContain("09:00:00.000+02:00");
		});

		it("should return correct day-of-week for full-day recurring events across DST transitions", () => {
			// Test case for GitHub issue #3976: recurring full-day events showing on wrong day
			// This happens when DST transitions change the UTC offset between occurrences
			const data = parseICS(`BEGIN:VCALENDAR
BEGIN:VEVENT
DTSTART;VALUE=DATE:20251027
DTEND;VALUE=DATE:20251028
RRULE:FREQ=WEEKLY;WKST=SU;COUNT=3
DTSTAMP:20260103T123138Z
UID:dst-test@google.com
SUMMARY:Weekly Monday Event
END:VEVENT
END:VCALENDAR`);

			// Simulate calendar with timezone (e.g., from X-WR-TIMEZONE or user config)
			// This is how MagicMirror handles full-day events from calendars with timezones
			data["dst-test@google.com"].start.tz = "America/Chicago";

			const pastMoment = moment("2025-10-01");
			const futureMoment = moment("2025-11-30");
			const instances = CalendarFetcherUtils.expandRecurringEvent(data["dst-test@google.com"], pastMoment, futureMoment);
			const startMoments = instances.map((i) => i.startMoment);

			// All occurrences should be on Monday (day() === 1) at midnight
			// Oct 27, 2025 - Before DST ends
			// Nov 3, 2025 - After DST ends (this was showing as Sunday before the fix)
			// Nov 10, 2025 - After DST ends
			expect(startMoments).toHaveLength(3);
			expect(startMoments[0].day()).toBe(1); // Monday
			expect(startMoments[0].format("YYYY-MM-DD")).toBe("2025-10-27");
			expect(startMoments[0].hour()).toBe(0); // Midnight
			expect(startMoments[1].day()).toBe(1); // Monday (not Sunday!)
			expect(startMoments[1].format("YYYY-MM-DD")).toBe("2025-11-03");
			expect(startMoments[1].hour()).toBe(0); // Midnight
			expect(startMoments[2].day()).toBe(1); // Monday
			expect(startMoments[2].format("YYYY-MM-DD")).toBe("2025-11-10");
			expect(startMoments[2].hour()).toBe(0); // Midnight
		});

		it("should show Facebook birthday events in the current year, not in the birth year", () => {
			// Facebook birthday calendars use DTSTART with the actual birth year (e.g. 1990),
			// which previously caused rrule.js to return the wrong year occurrence.
			// With rrule-temporal this works correctly without any special-casing.
			const data = parseICS(`BEGIN:VCALENDAR
BEGIN:VEVENT
DTSTART;VALUE=DATE:19900215
RRULE:FREQ=YEARLY
DTSTAMP:20260101T000000Z
UID:birthday_123456789@facebook.com
SUMMARY:Jane Doe's Birthday
END:VEVENT
END:VCALENDAR`);

			const thisYear = moment().year();

			const filteredEvents = CalendarFetcherUtils.filterEvents(data, {
				...defaultConfig,
				maximumNumberOfDays: 366
			});

			const birthdayEvents = filteredEvents.filter((e) => e.title === "Jane Doe's Birthday");
			expect(birthdayEvents.length).toBeGreaterThanOrEqual(1);

			// The event must expand to a recent year — NOT to the birth year 1990.
			// It should be the current or next year depending on whether Feb 15 has already passed.
			const startYear = moment(birthdayEvents[0].startDate, "x").year();
			expect(startYear).toBeGreaterThanOrEqual(thisYear);
			expect(startYear).toBeLessThanOrEqual(thisYear + 1);
		});

		it("should produce a correctly shaped event object with all required fields", () => {
			const start = moment().add(1, "day").startOf("hour").toDate();
			const end = moment().add(1, "day").startOf("hour").add(1, "hour")
				.toDate();

			const filteredEvents = CalendarFetcherUtils.filterEvents(
				{
					event1: {
						type: "VEVENT",
						start,
						end,
						summary: "Team Meeting",
						description: "Agenda TBD",
						location: "Room 42",
						geo: { lat: 52.52, lon: 13.4 },
						class: "PUBLIC",
						uid: "shaped-event@test"
					}
				},
				defaultConfig
			);

			expect(filteredEvents).toHaveLength(1);
			const ev = filteredEvents[0];
			expect(ev.title).toBe("Team Meeting");
			expect(ev.startDate).toBe(moment(start).format("x"));
			expect(ev.endDate).toBe(moment(end).format("x"));
			expect(ev.fullDayEvent).toBe(false);
			expect(ev.recurringEvent).toBe(false);
			expect(ev.class).toBe("PUBLIC");
			expect(ev.firstYear).toBe(moment(start).year());
			expect(ev.location).toBe("Room 42");
			expect(ev.geo).toEqual({ lat: 52.52, lon: 13.4 });
			expect(ev.description).toBe("Agenda TBD");
		});

		it("should return correct firstYear for a full-day event on January 1st", () => {
			// node-ical creates DATE-only events with the local Date constructor: new Date(year, month, day).
			// getFullYear() on a locally-constructed date always returns the correct calendar year
			// regardless of the server's UTC offset — guard against regressions that switch to getUTCFullYear().
			const data = parseICS(`BEGIN:VCALENDAR
BEGIN:VEVENT
DTSTART;VALUE=DATE:19900101
DTEND;VALUE=DATE:19900102
RRULE:FREQ=YEARLY
UID:newyear-birthday@test
SUMMARY:New Year Baby
END:VEVENT
END:VCALENDAR`);

			const filteredEvents = CalendarFetcherUtils.filterEvents(data, {
				...defaultConfig,
				maximumNumberOfDays: 366
			});

			const birthday = filteredEvents.find((e) => e.title === "New Year Baby");
			expect(birthday).toBeDefined();
			expect(birthday.firstYear).toBe(1990);
		});
	});

	describe("calculateFilterWindow", () => {
		it("ends maximumNumberOfDays after today's midnight", () => {
			const [, end] = CalendarFetcherUtils.calculateFilterWindow({ includePastEvents: false, maximumNumberOfDays: 30 });

			expect(end).toEqual(moment().startOf("day").add(30, "days").toDate());
		});

		it("starts now when includePastEvents is false", () => {
			const before = Date.now();
			const [start] = CalendarFetcherUtils.calculateFilterWindow({ includePastEvents: false, maximumNumberOfDays: 30 });
			const after = Date.now();

			expect(start.getTime()).toBeGreaterThanOrEqual(before);
			expect(start.getTime()).toBeLessThanOrEqual(after);
		});

		it("starts maximumNumberOfDays before today's midnight when includePastEvents is true", () => {
			const [start] = CalendarFetcherUtils.calculateFilterWindow({ includePastEvents: true, maximumNumberOfDays: 30 });

			expect(start).toEqual(moment().startOf("day").subtract(30, "days").toDate());
		});
	});

	describe("expandRecurringEvent", () => {
		it("should extend end to end-of-day when event has no DTEND", () => {
			// node-ical sets end === start when DTEND is absent; our code extends to endOf("day")
			const data = parseICS(`BEGIN:VCALENDAR
BEGIN:VEVENT
DTSTART:20260222T100000Z
UID:no-end-test@test
SUMMARY:No End Event
END:VEVENT
END:VCALENDAR`);

			const instances = CalendarFetcherUtils.expandRecurringEvent(data["no-end-test@test"], moment("2026-02-20"), moment("2026-02-24"));

			expect(instances).toHaveLength(1);
			expect(instances[0].endMoment.format("HH:mm:ss")).toBe("23:59:59");
		});

		it("should apply RECURRENCE-ID overrides (moved single occurrence)", () => {
			// A weekly event on Mondays at 10:00, but the second occurrence is moved to Tuesday 14:00
			const data = parseICS(`BEGIN:VCALENDAR
BEGIN:VEVENT
DTSTART;TZID=Europe/Berlin:20260302T100000
DTEND;TZID=Europe/Berlin:20260302T110000
RRULE:FREQ=WEEKLY;COUNT=3
UID:recurrence-override@test
SUMMARY:Weekly Standup
END:VEVENT
BEGIN:VEVENT
DTSTART;TZID=Europe/Berlin:20260310T140000
DTEND;TZID=Europe/Berlin:20260310T150000
RECURRENCE-ID;TZID=Europe/Berlin:20260309T100000
UID:recurrence-override@test
SUMMARY:Moved Standup
END:VEVENT
END:VCALENDAR`);

			const instances = CalendarFetcherUtils.expandRecurringEvent(
				data["recurrence-override@test"],
				moment("2026-03-01"),
				moment("2026-03-31")
			);

			expect(instances).toHaveLength(3);

			// First occurrence: Monday March 2, 10:00 (unchanged)
			expect(instances[0].startMoment.clone().tz("Europe/Berlin").format("YYYY-MM-DD HH:mm")).toBe("2026-03-02 10:00");
			expect(CalendarFetcherUtils.getTitleFromEvent(instances[0].event)).toBe("Weekly Standup");

			// Second occurrence: moved to Tuesday March 10, 14:00
			expect(instances[1].startMoment.clone().tz("Europe/Berlin").format("YYYY-MM-DD HH:mm")).toBe("2026-03-10 14:00");
			expect(CalendarFetcherUtils.getTitleFromEvent(instances[1].event)).toBe("Moved Standup");

			// Third occurrence: Monday March 16, 10:00 (unchanged)
			expect(instances[2].startMoment.clone().tz("Europe/Berlin").format("YYYY-MM-DD HH:mm")).toBe("2026-03-16 10:00");
		});

		it("should handle events with DURATION instead of DTEND", () => {
			// RFC 5545 allows DURATION as alternative to DTEND
			const data = parseICS(`BEGIN:VCALENDAR
BEGIN:VEVENT
DTSTART:20260315T090000Z
DURATION:PT1H30M
UID:duration-test@test
SUMMARY:Duration Event
END:VEVENT
END:VCALENDAR`);

			const instances = CalendarFetcherUtils.expandRecurringEvent(
				data["duration-test@test"],
				moment("2026-03-14"),
				moment("2026-03-16")
			);

			expect(instances).toHaveLength(1);
			// End should be 90 minutes after start
			const durationMinutes = instances[0].endMoment.diff(instances[0].startMoment, "minutes");
			expect(durationMinutes).toBe(90);
		});

		it("should handle recurring events with DURATION instead of DTEND", () => {
			const data = parseICS(`BEGIN:VCALENDAR
BEGIN:VEVENT
DTSTART;TZID=Europe/Berlin:20260301T080000
DURATION:PT45M
RRULE:FREQ=DAILY;COUNT=3
UID:recurring-duration@test
SUMMARY:Daily Scrum
END:VEVENT
END:VCALENDAR`);

			const instances = CalendarFetcherUtils.expandRecurringEvent(
				data["recurring-duration@test"],
				moment("2026-02-28"),
				moment("2026-03-05")
			);

			expect(instances).toHaveLength(3);
			for (const inst of instances) {
				const durationMinutes = inst.endMoment.diff(inst.startMoment, "minutes");
				expect(durationMinutes).toBe(45);
			}
			expect(instances[0].startMoment.clone().tz("Europe/Berlin").format("YYYY-MM-DD")).toBe("2026-03-01");
			expect(instances[1].startMoment.clone().tz("Europe/Berlin").format("YYYY-MM-DD")).toBe("2026-03-02");
			expect(instances[2].startMoment.clone().tz("Europe/Berlin").format("YYYY-MM-DD")).toBe("2026-03-03");
		});
	});

	describe("filterEvents error handling", () => {
		it("should skip a broken event but still return other valid events", () => {
			const start = moment().add(1, "hours").toDate();
			const end = moment().add(2, "hours").toDate();

			// A malformed rrule (missing .between) makes real node-ical throw inside
			// expandRecurringEvent; filterEvents should catch it, skip that event, and
			// still return the unaffected one. No mocking needed.
			const result = CalendarFetcherUtils.filterEvents(
				{
					brokenEvent: { type: "VEVENT", start, end, summary: "Broken", rrule: {} },
					goodEvent: { type: "VEVENT", start, end, summary: "Good" }
				},
				defaultConfig
			);

			expect(result).toHaveLength(1);
			expect(result[0].title).toBe("Good");
		});

		it("should let expandRecurringEvent throw through directly", () => {
			// A malformed rrule (missing .between) makes real node-ical throw, proving
			// expandRecurringEvent propagates errors instead of swallowing them.
			const event = { type: "VEVENT", start: new Date(), end: new Date(), summary: "Broken Event", rrule: {} };
			expect(() => CalendarFetcherUtils.expandRecurringEvent(event, moment(), moment().add(1, "days"))).toThrow(TypeError);
		});
	});

	describe("isDeclinedBy", () => {
		const declined = (address) => ({ params: { PARTSTAT: "DECLINED", CN: address }, val: `mailto:${address}` });
		const accepted = (address) => ({ params: { PARTSTAT: "ACCEPTED", CN: address }, val: `mailto:${address}` });

		it("should return false when no addresses are configured", () => {
			expect(CalendarFetcherUtils.isDeclinedBy({ attendee: declined("me@example.com") }, [])).toBe(false);
			expect(CalendarFetcherUtils.isDeclinedBy({ attendee: declined("me@example.com") }, undefined)).toBe(false);
		});

		it("should return false when the event has no attendees", () => {
			expect(CalendarFetcherUtils.isDeclinedBy({}, ["me@example.com"])).toBe(false);
		});

		it("should match a single attendee object (node-ical returns one object, not an array, for one ATTENDEE)", () => {
			expect(CalendarFetcherUtils.isDeclinedBy({ attendee: declined("me@example.com") }, ["me@example.com"])).toBe(true);
		});

		it("should match within an attendee array, ignoring case and the mailto: prefix", () => {
			const event = { attendee: [accepted("other@example.com"), { params: { PARTSTAT: "DECLINED" }, val: "MAILTO:Me@Example.com" }] };
			expect(CalendarFetcherUtils.isDeclinedBy(event, ["me@example.com"])).toBe(true);
		});

		it("should accept a single address as a string", () => {
			expect(CalendarFetcherUtils.isDeclinedBy({ attendee: declined("me@example.com") }, "me@example.com")).toBe(true);
		});

		it("should use the EMAIL parameter when the value is not a mailto address", () => {
			const event = { attendee: { params: { PARTSTAT: "DECLINED", EMAIL: "me@example.com" }, val: "urn:uuid:1234" } };
			expect(CalendarFetcherUtils.isDeclinedBy(event, ["me@example.com"])).toBe(true);
		});

		it("should not match when only another attendee declined", () => {
			const event = { attendee: [accepted("me@example.com"), declined("other@example.com")] };
			expect(CalendarFetcherUtils.isDeclinedBy(event, ["me@example.com"])).toBe(false);
		});

		it("should not match an attendee who has not declined", () => {
			expect(CalendarFetcherUtils.isDeclinedBy({ attendee: accepted("me@example.com") }, ["me@example.com"])).toBe(false);
		});
	});

	describe("filterEvents with hideEventsDeclinedBy", () => {
		// A daily series starting tomorrow; the second occurrence is overridden and declined by me@example.com.
		const tomorrow = moment().add(1, "days").startOf("day").add(10, "hours");
		const fmt = (m) => m.clone().utc().format("YYYYMMDDTHHmmss[Z]");
		const ics = (seriesPartstat) => [
			"BEGIN:VCALENDAR",
			"BEGIN:VEVENT",
			`DTSTART:${fmt(tomorrow)}`,
			`DTEND:${fmt(tomorrow.clone().add(1, "hours"))}`,
			"RRULE:FREQ=DAILY;COUNT=3",
			"UID:declined-series@test",
			"SUMMARY:Daily Sync",
			`ATTENDEE;PARTSTAT=${seriesPartstat};CN=me@example.com:mailto:me@example.com`,
			"ATTENDEE;PARTSTAT=ACCEPTED;CN=other@example.com:mailto:other@example.com",
			"END:VEVENT",
			"BEGIN:VEVENT",
			`DTSTART:${fmt(tomorrow.clone().add(1, "days"))}`,
			`DTEND:${fmt(tomorrow.clone().add(1, "days").add(1, "hours"))}`,
			`RECURRENCE-ID:${fmt(tomorrow.clone().add(1, "days"))}`,
			"UID:declined-series@test",
			"SUMMARY:Daily Sync",
			"ATTENDEE;PARTSTAT=DECLINED;CN=me@example.com:mailto:me@example.com",
			"ATTENDEE;PARTSTAT=ACCEPTED;CN=other@example.com:mailto:other@example.com",
			"END:VEVENT",
			"END:VCALENDAR"
		].join("\r\n");

		it("should show declined events when the option is not set", () => {
			const result = CalendarFetcherUtils.filterEvents(parseICS(ics("ACCEPTED")), defaultConfig);
			expect(result).toHaveLength(3);
		});

		it("should hide only the single occurrence that was declined", () => {
			const result = CalendarFetcherUtils.filterEvents(parseICS(ics("ACCEPTED")), { ...defaultConfig, hideEventsDeclinedBy: ["me@example.com"] });
			expect(result).toHaveLength(2);
			expect(result.map((event) => moment(Number(event.startDate)).format("YYYY-MM-DD"))).toEqual([
				tomorrow.format("YYYY-MM-DD"),
				tomorrow.clone().add(2, "days").format("YYYY-MM-DD")
			]);
		});

		it("should hide every occurrence when the whole series was declined", () => {
			const result = CalendarFetcherUtils.filterEvents(parseICS(ics("DECLINED")), { ...defaultConfig, hideEventsDeclinedBy: "me@example.com" });
			expect(result).toHaveLength(0);
		});

		it("should keep events declined by someone not listed", () => {
			const result = CalendarFetcherUtils.filterEvents(parseICS(ics("ACCEPTED")), { ...defaultConfig, hideEventsDeclinedBy: ["other@example.com"] });
			expect(result).toHaveLength(3);
		});
	});

	describe("filterEvents with excludedEvents and a renamed occurrence", () => {
		// A daily series starting tomorrow; the second occurrence has its own title.
		const tomorrow = moment().add(1, "days").startOf("day").add(10, "hours");
		const fmt = (m) => m.clone().utc().format("YYYYMMDDTHHmmss[Z]");
		const ics = [
			"BEGIN:VCALENDAR",
			"BEGIN:VEVENT",
			`DTSTART:${fmt(tomorrow)}`,
			`DTEND:${fmt(tomorrow.clone().add(1, "hours"))}`,
			"RRULE:FREQ=DAILY;COUNT=3",
			"UID:renamed-occurrence@test",
			"SUMMARY:Work shift",
			"END:VEVENT",
			"BEGIN:VEVENT",
			`DTSTART:${fmt(tomorrow.clone().add(1, "days"))}`,
			`DTEND:${fmt(tomorrow.clone().add(1, "days").add(1, "hours"))}`,
			`RECURRENCE-ID:${fmt(tomorrow.clone().add(1, "days"))}`,
			"UID:renamed-occurrence@test",
			"SUMMARY:Dentist",
			"END:VEVENT",
			"END:VCALENDAR"
		].join("\r\n");
		const getTitles = (excludedEvents) => CalendarFetcherUtils.filterEvents(parseICS(ics), { ...defaultConfig, excludedEvents }).map((event) => event.title);

		it("should exclude only the occurrence whose own title matches", () => {
			expect(getTitles(["Dentist"])).toEqual(["Work shift", "Work shift"]);
		});

		it("should keep a renamed occurrence of an excluded series", () => {
			expect(getTitles(["Work shift"])).toEqual(["Dentist"]);
		});

		it("should apply 'until' to the title of the occurrence", () => {
			expect(getTitles([{ filterBy: "Dentist", until: "1 hour" }])).toEqual(["Work shift", "Work shift"]);
			expect(getTitles([{ filterBy: "Work shift", until: "1 hour" }])).toEqual(["Dentist"]);
		});
	});

	describe("unwrapParameterValue", () => {
		it("should return the val of a ParameterValue object", () => {
			expect(CalendarFetcherUtils.unwrapParameterValue({ val: "Text", params: { LANGUAGE: "de" } })).toBe("Text");
		});

		it("should return a plain string unchanged", () => {
			expect(CalendarFetcherUtils.unwrapParameterValue("plain")).toBe("plain");
		});

		it("should return falsy values unchanged", () => {
			expect(CalendarFetcherUtils.unwrapParameterValue(undefined)).toBeUndefined();
			expect(CalendarFetcherUtils.unwrapParameterValue(false)).toBe(false);
		});
	});

	describe("getTitleFromEvent", () => {
		it("should return summary string directly", () => {
			expect(CalendarFetcherUtils.getTitleFromEvent({ summary: "My Event" })).toBe("My Event");
		});

		it("should unwrap ParameterValue summary", () => {
			expect(CalendarFetcherUtils.getTitleFromEvent({ summary: { val: "My Event", params: {} } })).toBe("My Event");
		});

		it("should fall back to description string", () => {
			expect(CalendarFetcherUtils.getTitleFromEvent({ description: "Desc" })).toBe("Desc");
		});

		it("should unwrap ParameterValue description as fallback title", () => {
			expect(CalendarFetcherUtils.getTitleFromEvent({ description: { val: "Desc", params: { LANGUAGE: "de" } } })).toBe("Desc");
		});

		it("should return 'Event' when neither summary nor description is present", () => {
			expect(CalendarFetcherUtils.getTitleFromEvent({})).toBe("Event");
		});
	});

	describe("filterEvents with ParameterValue properties", () => {
		it("should handle DESCRIPTION;LANGUAGE=de and LOCATION;LANGUAGE=de without [object Object]", () => {
			const start = moment().add(1, "hours").toDate();
			const end = moment().add(2, "hours").toDate();

			const filteredEvents = CalendarFetcherUtils.filterEvents(
				{
					event1: {
						type: "VEVENT",
						start,
						end,
						summary: "Test",
						description: { val: "Beschreibung", params: { LANGUAGE: "de" } },
						location: { val: "Berlin", params: { LANGUAGE: "de" } }
					}
				},
				defaultConfig
			);

			expect(filteredEvents).toHaveLength(1);
			expect(filteredEvents[0].description).toBe("Beschreibung");
			expect(filteredEvents[0].location).toBe("Berlin");
		});
	});

	describe("yearly events that restate DTSTART's day in BYMONTHDAY but omit BYMONTH", () => {
		// See GitHub issues #2547 and #3047: several calendar clients export a yearly
		// event (typically a birthday) as FREQ=YEARLY;BYMONTHDAY=<day of DTSTART> without
		// a BYMONTH part. RFC 5545 makes BYMONTHDAY an *expanding* rule part for YEARLY,
		// so a conforming expander returns that day in every month - the event then shows
		// up twelve times a year instead of once.

		const yearConfig = { ...defaultConfig, maximumNumberOfDays: 365 };

		const buildEvent = (rrule, dtstart = "20231002", dtend = "20231003") => {
			return parseICS(`BEGIN:VCALENDAR
BEGIN:VEVENT
DTSTART;VALUE=DATE:${dtstart}
DTEND;VALUE=DATE:${dtend}
RRULE:${rrule}
DTSTAMP:20230425T111027Z
UID:yearly-bymonthday@example.com
SUMMARY:Ted Birthday
END:VEVENT
END:VCALENDAR`);
		};

		const monthDaysOf = (events) => events.map((event) => moment(event.startDate, "x").format("MM-DD"));

		it("should occur only in DTSTART's month when BYMONTH is missing", () => {
			const data = buildEvent("FREQ=YEARLY;WKST=MO;INTERVAL=1;BYMONTHDAY=2");

			const monthDays = monthDaysOf(CalendarFetcherUtils.filterEvents(data, yearConfig));

			expect(monthDays.length).toBeGreaterThan(0);
			expect(monthDays).toEqual(monthDays.map(() => "10-02"));
		});

		it("should still expand a rule that lists several days of the month", () => {
			// FREQ=YEARLY;BYMONTHDAY=1,3 legitimately expands across the whole year.
			const data = buildEvent("FREQ=YEARLY;BYMONTHDAY=1,3");

			const months = new Set(monthDaysOf(CalendarFetcherUtils.filterEvents(data, yearConfig)).map((md) => md.slice(0, 2)));

			expect(months.size).toBe(12);
		});

		it("should still expand a rule that also constrains the weekday", () => {
			// "Every Friday the 13th" - BYDAY shapes the recurrence, so it must expand.
			const data = buildEvent("FREQ=YEARLY;BYMONTHDAY=13;BYDAY=FR");

			const monthDays = monthDaysOf(CalendarFetcherUtils.filterEvents(data, yearConfig));

			expect(monthDays.length).toBeGreaterThan(0);
			expect(monthDays.every((md) => md.endsWith("-13"))).toBe(true);
			expect(monthDays.some((md) => !md.startsWith("10"))).toBe(true);
		});

		it("should still expand when BYMONTHDAY does not match DTSTART's day", () => {
			// The day was not simply restated from DTSTART, so the rule means something else.
			const data = buildEvent("FREQ=YEARLY;WKST=MO;INTERVAL=1;BYMONTHDAY=7");

			const months = new Set(monthDaysOf(CalendarFetcherUtils.filterEvents(data, yearConfig)).map((md) => md.slice(0, 2)));

			expect(months.size).toBe(12);
		});

		it("should keep a well-formed yearly rule with BYMONTH on its single date", () => {
			const data = buildEvent("FREQ=YEARLY;WKST=MO;INTERVAL=1;BYMONTHDAY=2;BYMONTH=10");

			const monthDays = monthDaysOf(CalendarFetcherUtils.filterEvents(data, yearConfig));

			expect(monthDays).toEqual(["10-02"]);
		});

		it("should keep a plain yearly rule on its single date", () => {
			const data = buildEvent("FREQ=YEARLY");

			const monthDays = monthDaysOf(CalendarFetcherUtils.filterEvents(data, yearConfig));

			expect(monthDays).toEqual(["10-02"]);
		});
	});
});
