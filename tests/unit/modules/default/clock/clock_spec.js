import moment from "moment-timezone";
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
});
