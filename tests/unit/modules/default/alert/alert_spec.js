describe("Alert module", () => {
	let alertModule;

	beforeEach(async () => {
		vi.resetModules();
		vi.useFakeTimers();
		global.Module = {
			register: vi.fn((name, moduleDefinition) => {
				alertModule = moduleDefinition;
			})
		};
		// Dismisses itself after its ttl and calls onClose with a delay, like the real NotificationFx
		global.NotificationFx = class {
			constructor (options) {
				this.options = options;
				if (options.ttl) this.timer = setTimeout(() => this.dismiss(), options.ttl);
			}

			show () {}

			dismiss (close = true) {
				clearTimeout(this.timer);
				if (close) setTimeout(() => this.options.onClose(), 25);
			}
		};

		await import("../../../../../defaultmodules/alert/alert.js");

		alertModule.alerts = {};
		alertModule.config = { ...alertModule.defaults };
		alertModule.renderMessage = vi.fn().mockResolvedValue("message");
		alertModule.toggleBlur = vi.fn();
	});

	afterEach(() => {
		vi.useRealTimers();
		delete global.Module;
		delete global.NotificationFx;
	});

	it("should not close a newer alert when the timer of the replaced one expires", async () => {
		const sender = { name: "sender" };
		await alertModule.showAlert({ timer: 1000 }, sender);
		vi.advanceTimersByTime(500);
		await alertModule.showAlert({ timer: 2000 }, sender);

		vi.advanceTimersByTime(600);
		expect(alertModule.alerts.sender).toBeDefined();

		vi.advanceTimersByTime(1500);
		expect(alertModule.alerts.sender).toBeUndefined();
	});

	it("should keep an alert that is shown right after the previous one was hidden", async () => {
		const sender = { name: "sender" };
		await alertModule.showAlert({}, sender);
		alertModule.notificationReceived("HIDE_ALERT", undefined, sender);
		await alertModule.showAlert({}, sender);

		vi.advanceTimersByTime(100);
		expect(alertModule.alerts.sender).toBeDefined();
	});

	it("should not show an alert that was hidden while its template was rendering", async () => {
		const sender = { name: "sender" };
		const shown = alertModule.showAlert({}, sender);
		alertModule.notificationReceived("HIDE_ALERT", undefined, sender);
		await shown;

		expect(alertModule.alerts.sender).toBeUndefined();
		expect(alertModule.toggleBlur).not.toHaveBeenLastCalledWith(true);
	});

	it("should only show the last of two alerts sent while the template was rendering", async () => {
		const show = vi.spyOn(global.NotificationFx.prototype, "show");
		const sender = { name: "sender" };
		await Promise.all([alertModule.showAlert({}, sender), alertModule.showAlert({}, sender)]);

		expect(show).toHaveBeenCalledTimes(1);
		expect(alertModule.alerts.sender).toBeDefined();
	});
});
