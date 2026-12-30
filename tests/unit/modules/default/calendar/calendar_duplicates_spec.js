import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import moment from "moment-timezone";
import CalendarUtils from "../../../../../defaultmodules/calendar/calendarutils.mjs";

/**
 * Loads the calendar front end module with stubbed globals.
 * @returns {object} module instance
 */
const loadModule = function () {
	let definition;
	const code = fs.readFileSync(path.join(import.meta.dirname, "../../../../../defaultmodules/calendar/calendar.js"), "utf8");
	vm.runInNewContext(code, {
		CalendarUtils,
		moment,
		Module: { register: (name, def) => { definition = def; } },
		Log: { debug () {}, info () {}, warn () {}, error () {}, log () {} }
	});
	const instance = Object.create(definition);
	instance.config = { ...definition.defaults, calendars: [], customEvents: [] };
	return instance;
};

const start = moment().add(1, "day").startOf("day").add(19, "hours");
const event = (title, startMoment = start) => ({
	title,
	startDate: startMoment.format("x"),
	endDate: startMoment.clone().add(1, "hour").format("x")
});

describe("Calendar duplicate detection", () => {
	let calendar;

	/**
	 * Feeds events from two calendars to the module and returns the displayed list.
	 * @param {object[]} first events of the first calendar
	 * @param {object[]} second events of the second calendar
	 * @returns {object[]} the events createEventList returns for display
	 */
	const displayed = (first, second) => {
		calendar.calendarData = { "0:0": { events: first }, "0:1": { events: second } };
		return calendar.createEventList(true);
	};

	beforeEach(() => {
		calendar = loadModule();
	});

	it("hides events with identical titles and times", () => {
		expect(displayed([event("Chorister Rehearsal")], [event("Chorister Rehearsal")])).toHaveLength(1);
	});

	it("keeps events with different titles", () => {
		expect(displayed([event("Chorister Rehearsal")], [event("Parish Choir Rehearsal")])).toHaveLength(2);
	});

	it("keeps events with different times", () => {
		expect(displayed([event("Chorister Rehearsal")], [event("Chorister Rehearsal", start.clone().subtract(1, "hour"))])).toHaveLength(2);
	});

	it("hides duplicates of multi-day events that are split into one entry per day", () => {
		calendar.config.sliceMultiDayEvents = true;
		const trip = () => ({ ...event("Trip"), endDate: start.clone().add(2, "days").format("x") });

		expect(displayed([trip()], [trip()]).map((entry) => entry.displayTitle)).toEqual(["Trip (1/3)", "Trip (2/3)", "Trip (3/3)"]);
	});

	it("hides duplicates in the same calendar", () => {
		expect(displayed([event("Chorister Rehearsal"), event("Chorister Rehearsal")], [])).toHaveLength(1);
	});

	it("compares titles after customEvents transforms are applied", () => {
		calendar.config.customEvents = [{ keyword: "🎵", transform: { search: "🎵 ", replace: "" } }];
		expect(displayed([event("Chorister Rehearsal")], [event("🎵 Chorister Rehearsal")])).toHaveLength(1);
		expect(displayed([event("🎵 Chorister Rehearsal")], [event("Chorister Rehearsal")])).toHaveLength(1);
	});

	it("only applies a transform when its keyword matches the title", () => {
		calendar.config.customEvents = [{ keyword: "Choir", transform: { search: "🎵 ", replace: "" } }];
		expect(displayed([event("Chorister Rehearsal")], [event("🎵 Chorister Rehearsal")])).toHaveLength(2);
	});

	it("keeps the original title and exposes the transformed one as displayTitle", () => {
		calendar.config.customEvents = [{ keyword: "🎵", transform: { search: "🎵 ", replace: "" } }];
		const [shown] = displayed([event("🎵 Chorister Rehearsal")], []);
		expect(shown.title).toBe("🎵 Chorister Rehearsal");
		expect(shown.displayTitle).toBe("Chorister Rehearsal");
	});

	it("calculates the age for the year of the event", () => {
		calendar.config.customEvents = [{ keyword: "birthday", transform: { search: "^(.+)'s birthday (\\d{4})$", replace: "$1 ($2)", yearmatchgroup: 2 } }];
		const nextYear = moment().add(1, "year").startOf("year").add(2, "days");
		const [first, second] = displayed([event("Alice's birthday 1990"), event("Bob's birthday 1990", nextYear)], []);
		expect(first.displayTitle).toBe(`Alice (${start.year() - 1990})`);
		expect(second.displayTitle).toBe(`Bob (${nextYear.year() - 1990})`);
	});
});
