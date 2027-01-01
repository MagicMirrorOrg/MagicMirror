const Agent = vi.fn(class {});

vi.mock("node:child_process", () => ({ spawn: vi.fn() }));
vi.mock("undici", () => ({ Agent, setGlobalDispatcher: vi.fn() }));
vi.mock("../../../js/server.mjs", () => ({
	default: class {
		open () {
			return Promise.resolve({ app: {}, io: {} });
		}
	}
}));
vi.mock("../../../js/utils.mjs", () => ({
	ConfigError: class extends Error {},
	loadConfig: () => {
		const config = { defaultModulesDir: "defaultmodules", foreignModulesDir: "modules", customCss: "config/custom.css", modules: [] };
		return { fullConf: config, redactedConf: config };
	},
	moduleHasValidPosition: () => true
}));

describe("App fetch timeout", () => {
	const originalConfig = global.config;

	beforeEach(() => {
		vi.resetModules();
		Agent.mockClear();
		// The app registers process wide handlers when it is imported
		vi.spyOn(process, "on").mockReturnValue(process);
	});

	afterEach(() => {
		global.config = originalConfig;
		vi.unstubAllEnvs();
		vi.restoreAllMocks();
	});

	it.each([
		["3000", 3000],
		[undefined, 30000]
	])("should use a number for mmFetchTimeout=%s", async (value, timeout) => {
		vi.stubEnv("mmFetchTimeout", value);
		const { default: app } = await import("../../../js/app.mjs");

		await app.start();

		expect(Agent).toHaveBeenCalledExactlyOnceWith({ connect: { timeout } });
	});
});
