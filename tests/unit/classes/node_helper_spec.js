import NodeHelper from "../../../js/node_helper.mjs";

describe("NodeHelper of a module in a subfolder", () => {
	const originalConfig = global.config;
	let helper;

	beforeEach(() => {
		vi.stubEnv("SECRET_SUBFOLDER_TEST", "real value");
		global.config = { cors: "disabled", modules: [{ module: "folder/MMM-Test", config: { apiKey: "real value" } }] };
		global.configRedacted = { modules: [{ module: "folder/MMM-Test", config: { apiKey: "**SECRET_SUBFOLDER_TEST**" } }] };

		const Helper = NodeHelper.create({ socketNotificationReceived: vi.fn() });
		helper = new Helper();
		helper.setName("MMM-Test");
	});

	afterEach(() => {
		vi.unstubAllEnvs();
		global.config = originalConfig;
		delete global.configRedacted;
	});

	it("should find the server module config", () => {
		expect(helper.getServerModuleConfig()).toEqual({ apiKey: "real value" });
	});

	it("does not restore secrets from socket payloads", () => {
		let receive;
		const socket = { onAny: (callback) => { receive = callback; } };
		helper.setSocketIO({ of: () => ({ on: (event, callback) => callback(socket) }) });
		const payload = { apiKey: "**SECRET_SUBFOLDER_TEST**", other: "**SECRET_OTHER**" };

		receive("CONFIG", payload);

		expect(helper.socketNotificationReceived).toHaveBeenCalledWith("CONFIG", payload);
	});
});
