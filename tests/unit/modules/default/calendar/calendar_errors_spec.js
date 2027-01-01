import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const URL_A = "https://a.example/cal.ics";
const URL_B = "https://b.example/cal.ics";
const ID_A = "0:0";
const ID_B = "0:1";

/**
 * Loads the calendar front end module with stubbed globals.
 * @returns {object} module instance with updateDom spy
 */
const loadModule = function () {
	let definition;
	const code = fs.readFileSync(path.join(import.meta.dirname, "../../../../../defaultmodules/calendar/calendar.js"), "utf8");
	vm.runInNewContext(code, {
		URL,
		Module: { register: (name, def) => { definition = def; } },
		document: { createElement: () => ({ innerHTML: "", className: "", children: [], appendChild (c) { this.children.push(c); } }) },
		Log: { debug () {}, warn () {}, error () {}, log () {} }
	});
	const instance = Object.create(definition);
	instance.config = { ...definition.defaults, calendars: [{ url: URL_A }, { url: URL_B }] };
	instance.data = { index: 0 };
	instance.identifier = "calendar_1";
	instance.name = "calendar";
	instance.calendarData = {};
	instance.calendarDisplayer = {};
	instance.errors = {};
	instance.loaded = false;
	instance.translate = (key, vars) => (vars ? `${key}(${vars.ERROR})` : key);
	instance.updateDom = vi.fn();
	instance.broadcastEvents = vi.fn();
	instance.createEventList = vi.fn(() => instance.events || []);
	return instance;
};

const ok = (calendarId, checksum = "x") => ({ calendarId, events: [], checksum });
const fail = (calendarId) => ({ calendarId, error_type: "MODULE_ERROR_NO_CONNECTION" });

describe("Calendar error handling", () => {
	it("maps external fetch notifications from URL to calendar ID", () => {
		const m = loadModule();
		m.sendSocketNotification = vi.fn();

		m.notificationReceived("FETCH_CALENDAR", { url: URL_A });

		expect(m.sendSocketNotification).toHaveBeenCalledWith("FETCH_CALENDAR", ID_A);
	});

	it("ignores URL-shaped and noncanonical IDs on the socket", () => {
		const m = loadModule();
		for (const invalidId of [URL_A, "0:0:1", "0:", "1:0"]) {
			m.socketNotificationReceived("CALENDAR_EVENTS", ok(invalidId));
		}
		expect(m.loaded).toBe(false);
		expect(m.calendarData).toEqual({});
	});

	it("redraws after recovery even if the events checksum is unchanged", () => {
		const m = loadModule();
		m.socketNotificationReceived("CALENDAR_EVENTS", ok(ID_A));
		m.updateDom.mockClear();

		m.socketNotificationReceived("CALENDAR_ERROR", fail(ID_A));
		expect(m.getDom().innerHTML).toContain("MODULE_CONFIG_ERROR");
		m.updateDom.mockClear();

		m.socketNotificationReceived("CALENDAR_EVENTS", ok(ID_A));
		expect(m.updateDom).toHaveBeenCalled();
		expect(m.getDom().innerHTML).not.toContain("MODULE_CONFIG_ERROR");
	});

	it("keeps showing the error until every failing calendar has recovered", () => {
		const m = loadModule();
		m.socketNotificationReceived("CALENDAR_ERROR", fail(ID_A));
		m.socketNotificationReceived("CALENDAR_ERROR", fail(ID_B));
		m.socketNotificationReceived("CALENDAR_EVENTS", ok(ID_A));
		expect(m.getDom().innerHTML).toContain("MODULE_CONFIG_ERROR");
		m.socketNotificationReceived("CALENDAR_EVENTS", ok(ID_B));
		expect(m.getDom().innerHTML).not.toContain("MODULE_CONFIG_ERROR");
	});

	it("shows the full error when there are no events to display", () => {
		const m = loadModule();
		m.socketNotificationReceived("CALENDAR_ERROR", fail(ID_A));
		expect(m.shouldShowError([])).toBe(true);
	});

	it("keeps other calendars' events visible when one calendar fails", () => {
		const m = loadModule();
		m.socketNotificationReceived("CALENDAR_ERROR", fail(ID_A));
		expect(m.shouldShowError([{ calendarId: ID_B }])).toBe(false);
	});

	describe("staleLabelForId", () => {
		it("uses the calendar name when configured", () => {
			const m = loadModule();
			m.config.calendars = [{ url: URL_A, name: "Work" }];
			expect(m.staleLabelForId(ID_A)).toBe("Work");
		});

		it("falls back to the hostname", () => {
			const m = loadModule();
			m.config.calendars = [{ url: URL_A }];
			expect(m.staleLabelForId(ID_A)).toBe("a.example");
		});

		it("falls back to the raw url when it cannot be parsed", () => {
			const m = loadModule();
			m.config.calendars = [{ url: "not a url" }];
			expect(m.staleLabelForId(ID_A)).toBe("not a url");
		});
	});

	it("wraps the message in the module error when replacing the calendar", () => {
		const m = loadModule();
		m.socketNotificationReceived("CALENDAR_ERROR", fail(ID_A));
		expect(m.getDom().innerHTML).toBe("MODULE_CONFIG_ERROR(MODULE_ERROR_NO_CONNECTION)");
	});

	it("names the calendar and the short error in the stale note", () => {
		const m = loadModule();
		m.config.calendars = [{ url: URL_A }];
		m.socketNotificationReceived("CALENDAR_ERROR", fail(ID_A));
		expect(m.staleNoteText(ID_A)).toBe("a.example: MODULE_ERROR_NO_CONNECTION");
	});

	it("shows one note for calendars that would produce the same note", () => {
		const m = loadModule();
		m.config.calendars = [{ url: URL_A }, { url: `${URL_A}?other` }];
		m.socketNotificationReceived("CALENDAR_ERROR", fail(ID_A));
		m.socketNotificationReceived("CALENDAR_ERROR", fail(ID_B));
		expect(m.staleNotes()).toEqual(["a.example: MODULE_ERROR_NO_CONNECTION"]);
	});

	describe("markStale", () => {
		const cell = () => ({ className: "", children: [], prepend (el) { this.children.unshift(el); } });

		it("adds the stale class and puts the icon in the symbol cell", () => {
			const m = loadModule();
			const row = cell(),
				symbol = cell(),
				title = cell();
			m.markStale(row, symbol, title);
			expect(row.className).toContain("stale");
			expect(symbol.children[0].className).toBe("stale-icon fa-solid fa-triangle-exclamation");
			expect(title.children).toHaveLength(0);
		});

		it("puts the icon in the title cell when symbols are not displayed", () => {
			const m = loadModule();
			m.config.displaySymbol = false;
			const row = cell(),
				symbol = cell(),
				title = cell();
			m.markStale(row, symbol, title);
			expect(title.children[0].className).toBe("stale-icon fa-solid fa-triangle-exclamation");
			expect(symbol.children).toHaveLength(0);
		});
	});
});
