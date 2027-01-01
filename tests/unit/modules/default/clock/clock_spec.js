import moment from "moment-timezone";
import * as SunCalc from "suncalc";
import defaults from "../../../../../js/defaults.mjs";

describe("Clock module", () => {
	let clockModule;
	let updates;

	beforeEach(async () => {
		vi.useFakeTimers();
		vi.resetModules();

		globalThis.moment = moment;
		globalThis.config = { timeFormat: 24, language: "en" };
		global.Module = {
			register: vi.fn((name, moduleDefinition) => {
				clockModule = moduleDefinition;
			})
		};
		global.Log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };

		await import(`../../../../../${defaults.defaultModulesDir}/clock/clock.js`);
		clockModule.name = "clock";
		clockModule.config = { ...clockModule.defaults };

		// Record the wall-clock time of every DOM update
		updates = [];
		clockModule.updateDom = vi.fn(() => updates.push(new Date(Date.now())));
		clockModule.sendNotification = vi.fn();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	/**
	 * Simulates a timer that fires late (throttled or paused browser timers):
	 * the wall clock moves on while no timers run.
	 * @param {number} ms how late the next timer fires
	 */
	const delayNextTimer = (ms) => {
		vi.setSystemTime(Date.now() + ms);
	};

	describe("update scheduling without seconds", () => {
		beforeEach(() => {
			clockModule.config.displaySeconds = false;
			vi.setSystemTime(new Date(2026, 11, 19, 12, 0, 30, 0));
			clockModule.start();
		});

		it("updates just after the minute changes", () => {
			vi.advanceTimersByTime(31_000);

			expect(updates).toHaveLength(1);
			expect(updates[0].getMinutes()).toBe(1);
			expect(updates[0].getSeconds()).toBe(0);
		});

		it("realigns to the minute after a late timer", () => {
			vi.advanceTimersByTime(31_000); // 12:01:00.050
			delayNextTimer(2_000);
			vi.advanceTimersByTime(60_000); // the late update, at 12:02:02.050
			vi.advanceTimersByTime(60_000);

			expect(updates).toHaveLength(3);
			expect(updates[1].getSeconds()).toBe(2);
			expect(updates[2].getMinutes()).toBe(3);
			expect(updates[2].getSeconds()).toBe(0);
			expect(updates[2].getMilliseconds()).toBeLessThan(100);
		});

		it("does not accumulate lateness over many late timers", () => {
			vi.advanceTimersByTime(31_000);
			for (let i = 0; i < 30; i++) {
				delayNextTimer(1_500);
				vi.advanceTimersByTime(60_000);
			}
			const fired = updates.length;
			vi.advanceTimersByTime(60_000);

			expect(updates).toHaveLength(fired + 1);
			expect(updates.at(-1).getSeconds()).toBe(0);
			expect(updates.at(-1).getMilliseconds()).toBeLessThan(100);
		});
	});

	describe("update scheduling with seconds", () => {
		beforeEach(() => {
			clockModule.config.displaySeconds = true;
			vi.setSystemTime(new Date(2026, 11, 19, 12, 0, 30, 400));
			clockModule.start();
		});

		it("realigns to the second after a late timer", () => {
			vi.advanceTimersByTime(650); // 12:00:31.050
			delayNextTimer(1_300);
			vi.advanceTimersByTime(1_000); // the late update, at 12:00:33.350
			vi.advanceTimersByTime(1_000);

			expect(updates).toHaveLength(3);
			expect(updates[2].getSeconds()).toBe(34);
			expect(updates[2].getMilliseconds()).toBeLessThan(100);
		});
	});

	const createElement = () => ({
		innerHTML: "",
		style: {},
		classList: { add () {} },
		children: [],
		appendChild (child) {
			this.children.push(child);
		}
	});

	describe("sun times", () => {
		beforeEach(() => {
			vi.stubGlobal("SunCalc", SunCalc);
			vi.stubGlobal("formatTime", (config, time) => moment(time).tz(config.timezone).format("HH:mm"));
			vi.stubGlobal("document", { createElement });
			Object.assign(clockModule.config, { showSunTimes: true, timezone: "Europe/Oslo", lat: 69.65, lon: 18.96 });
		});

		afterEach(() => {
			vi.unstubAllGlobals();
		});

		const getSun = (time) => {
			vi.setSystemTime(new Date(time));

			const [digital] = clockModule.getDom().children;
			const { innerHTML } = digital.children.find((child) => child.className.startsWith("sun"));

			return {
				isUp: innerHTML.startsWith("<span class=\"bright\">"),
				texts: Array.from(innerHTML.matchAll(/>([^<>]+)</g), ([, text]) => text.trim())
			};
		};

		// In northern Norway the sun stays down until 2026-01-15 and stays up between 2026-05-18 and 2026-07-26
		it.each([
			["before sunrise", "2026-03-01T06:00:00+01:00", false, ["1h 10m", "07:10", "16:44"]],
			["while the sun is up", "2026-03-01T12:00:00+01:00", true, ["4h 44m", "07:10", "16:44"]],
			["after sunset", "2026-03-01T18:00:00+01:00", false, ["13h 5m", "07:10", "16:44"]],
			["during polar night", "2026-12-27T12:00:00+01:00", false, ["...", "...", "..."]],
			["on the last day of polar night", "2026-01-14T06:00:00+01:00", false, ["29h 29m", "...", "..."]],
			["when the sun rises and stays up", "2026-05-18T12:00:00+02:00", true, ["...", "00:51", "..."]],
			["during midnight sun", "2026-06-21T12:00:00+02:00", true, ["...", "...", "..."]],
			["when the sun sets for the first time after midnight sun", "2026-07-25T12:00:00+02:00", true, ["12h 37m", "...", "00:37"]]
		])("shows the sun times %s", (_, time, isUp, texts) => {
			expect(getSun(time)).toEqual({ isUp, texts });
		});
	});

	describe("moon times", () => {
		beforeEach(() => {
			vi.stubGlobal("SunCalc", SunCalc);
			vi.stubGlobal("formatTime", (config, time) => moment(time).format("HH:mm"));
			vi.stubGlobal("document", { createElement });
			Object.assign(clockModule.config, { showMoonTimes: true, timezone: "Europe/Berlin", lat: 52.52, lon: 13.405 });
		});

		afterEach(() => {
			vi.unstubAllGlobals();
		});

		const getMoon = (time) => {
			vi.setSystemTime(new Date(time));

			const [digital] = clockModule.getDom().children;

			return digital.children.find((child) => child.className.startsWith("moon")).innerHTML;
		};

		const isMoonHighlighted = (time) => getMoon(time).startsWith("<span class=\"bright\">");

		// In Berlin the moon rose on 2026-12-25 at 17:36, set on 2026-12-26 at 10:17 and rose again at 19:11
		it.each([
			["after midnight, when it rose the evening before", "2026-12-26T02:00:00+01:00", true],
			["between moonset and moonrise", "2026-12-26T14:00:00+01:00", false],
			["after moonrise", "2026-12-26T22:00:00+01:00", true]
		])("highlights the moon only while it is up: %s", (_, time, isUp) => {
			expect(isMoonHighlighted(time)).toBe(isUp);
		});

		it("highlights the moon all day when it does not set, also while only its upper limb is up", () => {
			Object.assign(clockModule.config, { timezone: "UTC", lat: -62, lon: 13.4 });

			expect(isMoonHighlighted("2026-01-15T21:17:00Z")).toBe(true);
		});

		// In Berlin the moon rises on 2026-01-25 at 10:04 and sets on 2026-01-26 at 01:15
		it.each([
			["before moonrise", "2026-01-25T08:00:00+01:00", "01:15"],
			["after moonrise", "2026-01-25T20:00:00+01:00", "01:15"],
			// On 2026-01-10 the moon sets at 10:53 and does not rise again that day
			["after moonset on a day without moonrise", "2026-01-10T20:00:00+01:00", "10:53"]
		])("does not compare a missing moon event with now: %s", (_, time, expected) => {
			vi.stubGlobal("formatTime", (config, date) => moment(date).tz(config.timezone).format("HH:mm"));

			expect(getMoon(time)).toContain(`fa-arrow-down" aria-hidden="true"></i> ${expected}</span>`);
		});

		// Full moon was on 2026-12-24 at 02:28, new moon is on 2027-01-07 at 21:24
		it.each([
			["the evening before full moon", "2026-12-23T21:00:00+01:00", "🌕"],
			["three days after full moon", "2026-12-26T21:00:00+01:00", "🌖"],
			["the day before new moon", "2027-01-06T21:00:00+01:00", "🌑"]
		])("shows the icon of the nearest moon phase: %s", (_, time, icon) => {
			clockModule.config.showMoonTimes = "phase";

			expect(getMoon(time)).toContain(icon);
		});
	});
});
