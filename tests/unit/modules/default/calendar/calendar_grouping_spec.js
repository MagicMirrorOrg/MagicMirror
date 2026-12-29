import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import moment from "moment-timezone";
import CalendarUtils from "../../../../../defaultmodules/calendar/calendarutils.mjs";

const TODAY = moment("2026-11-19T08:00:00");
const CALENDAR_URL = "fixture://test";
const FILE = path.join(import.meta.dirname, "../../../../../defaultmodules/calendar/calendar.js");

const loadCalendar = function (config, events) {
	let definition;
	const context = vm.createContext({
		CalendarUtils,
		Log: { debug () {}, info () {}, warn () {}, error () {} },
		Module: { register (name, module) { expect(name).toBe("calendar"); definition = module; } },
		moment
	});
	vm.runInContext(fs.readFileSync(FILE, "utf8"), context, { filename: FILE });
	const calendar = Object.create(definition);
	calendar.config = {
		...definition.defaults,
		calendars: [{ url: CALENDAR_URL }],
		hideDuplicates: false,
		...config
	};
	calendar.data = { index: 0 };
	calendar.calendarData = { "0:0": { events } };
	return calendar;
};

const event = function (title, day, hour = 9, duration = 1) {
	const start = TODAY.clone().add(day, "days").hour(hour);
	return {
		title,
		startDate: start.format("x"),
		endDate: start.clone().add(duration, "hours").format("x")
	};
};

const titles = (events) => events.map(({ title }) => title);

describe("calendar date limiting", () => {
	beforeEach(() => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(TODAY.toDate());
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("keeps only unfinished events starting inside the day range", () => {
		const events = [
			event("before range", -1, 23, 10),
			event("finished", 0, 6),
			event("later today", 0, 16),
			event("tomorrow", 1),
			event("after range", 2, 0)
		];
		const calendar = loadCalendar({ limitDays: 2 }, events);

		expect(titles(calendar.createEventList(true))).toEqual(["later today", "tomorrow"]);
	});

	it("applies the entry limit after limiting days", () => {
		const events = [event("tomorrow", 1), event("second today", 0, 11), event("first today", 0, 10)];
		const calendar = loadCalendar({ limitDays: 1, maximumEntries: 1 }, events);

		expect(titles(calendar.createEventList(true))).toEqual(["first today"]);
	});

	it("does not spend a calendar's only slot on an overnight event outside the day range", () => {
		const events = [event("overnight", -1, 23, 10), event("today", 0)];
		const calendar = loadCalendar({ limitDays: 1, maximumEntries: 1 }, events);

		expect(titles(calendar.createEventList(true))).toEqual(["today"]);
		expect(titles(calendar.createEventList(false))).toEqual(["overnight", "today"]);
	});

	it("limits eligible entries in each calendar before combining them", () => {
		const calendar = loadCalendar({
			limitDays: 1,
			calendars: [{ url: CALENDAR_URL, maximumEntries: 1, pastDaysCount: 1 }, { url: "fixture://second" }]
		}, [event("finished", 0, 6), event("later", 0, 11), event("first", 0, 9)]);
		calendar.calendarData["0:1"] = { events: [event("second", 0, 10)] };

		expect(titles(calendar.createEventList(true))).toEqual(["first", "second"]);
	});

	it("applies the day range to each slice of an overnight event", () => {
		const calendar = loadCalendar({ limitDays: 1, maximumEntries: 1, sliceMultiDayEvents: true }, [event("overnight", -1, 23, 10), event("today", 0, 11)]);

		expect(titles(calendar.createEventList(true))).toEqual(["overnight (2/2)"]);
	});

	it("preserves the unlimited-days path", () => {
		const events = [event("tomorrow", 1), event("later today", 0, 16)];
		const calendar = loadCalendar({ limitDays: 0 }, events);

		expect(titles(calendar.createEventList(true))).toEqual(["later today", "tomorrow"]);
	});
});
