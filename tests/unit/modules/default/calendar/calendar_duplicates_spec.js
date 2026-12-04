import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import CalendarUtils from "../../../../../defaultmodules/calendar/calendarutils.mjs";

/**
 * Loads the calendar front end module with stubbed globals.
 * @returns {object} module instance
 */
const loadModule = function () {
	let definition;
	const code = fs.readFileSync(path.join(__dirname, "../../../../../defaultmodules/calendar/calendar.js"), "utf8");
	vm.runInNewContext(code, {
		CalendarUtils,
		Module: { register: (name, def) => { definition = def; } },
		Log: { debug () {}, info () {}, warn () {}, error () {}, log () {} }
	});
	const instance = Object.create(definition);
	instance.config = { ...definition.defaults, customEvents: [] };
	return instance;
};

const event = (title) => ({ title, startDate: "1796410200000", endDate: "1796413800000" });

describe("Calendar duplicate detection", () => {
	let calendar;

	beforeEach(() => {
		calendar = loadModule();
	});

	it("treats events with identical titles and times as duplicates", () => {
		expect(calendar.listContainsEvent([event("Chorister Rehearsal")], event("Chorister Rehearsal"))).toBe(true);
	});

	it("does not treat events with different titles as duplicates", () => {
		expect(calendar.listContainsEvent([event("Chorister Rehearsal")], event("Parish Choir Rehearsal"))).toBe(false);
	});

	it("does not treat events with different times as duplicates", () => {
		const other = { ...event("Chorister Rehearsal"), startDate: "1796406600000" };
		expect(calendar.listContainsEvent([event("Chorister Rehearsal")], other)).toBe(false);
	});

	it("compares titles after customEvents transforms are applied", () => {
		calendar.config.customEvents = [{ keyword: "🎵", transform: { search: "🎵 ", replace: "" } }];
		expect(calendar.listContainsEvent([event("Chorister Rehearsal")], event("🎵 Chorister Rehearsal"))).toBe(true);
		expect(calendar.listContainsEvent([event("🎵 Chorister Rehearsal")], event("Chorister Rehearsal"))).toBe(true);
	});

	it("only applies a transform when its keyword matches the title", () => {
		calendar.config.customEvents = [{ keyword: "Choir", transform: { search: "🎵 ", replace: "" } }];
		expect(calendar.listContainsEvent([event("Chorister Rehearsal")], event("🎵 Chorister Rehearsal"))).toBe(false);
	});
});
