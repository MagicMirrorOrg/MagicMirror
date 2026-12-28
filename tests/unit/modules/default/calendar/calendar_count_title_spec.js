import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import moment from "moment-timezone";
import CalendarUtils from "../../../../../defaultmodules/calendar/calendarutils.mjs";

const createElement = () => ({
	innerHTML: "",
	className: "",
	style: {},
	children: [],
	appendChild (child) {
		this.children.push(child);
	}
});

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
		document: { createElement },
		Module: { register: (name, def) => { definition = def; } },
		Log: globalThis.Log
	});
	const instance = Object.create(definition);
	instance.config = { ...definition.defaults, calendars: [{ repeatingCountTitle: "Birthday" }], displayRepeatingCountTitle: true };
	instance.data = { index: 0 };
	instance.errors = {};
	instance.translate = (key) => key;
	return instance;
};

describe("Calendar repeating count title", () => {
	beforeAll(() => {
		vi.stubGlobal("Log", { debug () {}, info () {}, warn () {}, error () {}, log () {} });
	});

	afterAll(() => {
		vi.unstubAllGlobals();
	});

	const start = moment().add(1, "day").startOf("day").add(19, "hours");

	/**
	 * Renders a single event and returns its title.
	 * @param {number} [firstYear] the year of the first occurrence, only set for recurring events
	 * @returns {string} the displayed title
	 */
	const displayedTitle = (firstYear) => {
		const calendar = loadModule();
		const event = {
			title: "Alice",
			startDate: start.format("x"),
			endDate: start.clone().add(1, "hour").format("x"),
			location: false,
			firstYear
		};
		calendar.calendarData = { "0:0": { events: [event] } };
		const [eventWrapper] = calendar.getDom().children;
		return eventWrapper.children.find((cell) => cell.className.startsWith("title")).innerHTML;
	};

	it("adds the number of years and the count title", () => {
		expect(displayedTitle(start.year() - 5)).toBe("Alice, 5 Birthday");
	});

	it("adds nothing in the year of the first occurrence", () => {
		expect(displayedTitle(start.year())).toBe("Alice");
	});

	it("adds nothing to events that do not repeat", () => {
		expect(displayedTitle(undefined)).toBe("Alice");
	});
});
