describe("Alert timer", () => {
	let alertModule;

	beforeEach(async () => {
		vi.resetModules();
		vi.useFakeTimers();
		global.Module = {
			register: vi.fn((name, moduleDefinition) => {
				alertModule = moduleDefinition;
			})
		};
		// Dismisses itself after its ttl, like the real NotificationFx
		global.NotificationFx = class {
			constructor (options) {
				this.options = options;
				if (options.ttl) this.timer = setTimeout(() => this.options.onClose(), options.ttl);
			}

			show () {}

			dismiss () {
				clearTimeout(this.timer);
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
});
