import fs from "node:fs";
import path from "node:path";
import { ConfigError, loadConfig } from "../../../js/utils.mjs";
import Log from "../../../js/logger.mjs";

const loadConfigWithModules = (modules, configFilename = `${process.cwd()}/tests/configs/modules-test.js`) => {
	const previousConfigurationFile = global.configuration_file;
	global.configuration_file = configFilename;
	vi.spyOn(fs, "readFileSync").mockImplementationOnce(() => `module.exports = { modules: ${JSON.stringify(modules)} };`);

	try {
		return loadConfig();
	} finally {
		if (previousConfigurationFile === undefined) {
			delete global.configuration_file;
		} else {
			global.configuration_file = previousConfigurationFile;
		}
	}
};

const expectConfigErrorForModules = (modules, message) => {
	expect(() => {
		loadConfigWithModules(modules);
	}).toThrow(expect.objectContaining({
		name: ConfigError.name,
		message: expect.stringContaining(message)
	}));
	expect(process.exit).not.toHaveBeenCalled();
};

describe("utils", () => {
	let originalReadFileSync;

	beforeEach(() => {
		originalReadFileSync = fs.readFileSync;

		vi.spyOn(fs, "readFileSync").mockImplementation((fileName, ...args) => {
			if (fileName === path.resolve(import.meta.dirname, "../../../index.html")) {
				return `
					<div class="region top bar"></div><!-- <div class="region hidden area"></div> -->
					<div class="region lower third"></div><div class="region side left extra"></div>
					<!--
						<div class="region hidden multiline"></div>
					-->
					<div class="region top bar"></div>
				`;
			}

			return originalReadFileSync.call(fs, fileName, ...args);
		});

		vi.spyOn(Log, "info").mockImplementation(() => {});
		vi.spyOn(Log, "warn").mockImplementation(() => {});
		vi.spyOn(Log, "error").mockImplementation(() => {});
		vi.spyOn(process, "exit").mockImplementation(() => {});
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("accepts valid module entries", () => {
		expect(() => {
			loadConfigWithModules([
				{ module: "clock", position: "top_bar" },
				{ module: "newsfeed" }
			]);
		}).not.toThrow();
		expect(Log.error).not.toHaveBeenCalled();
	});

	it("ignores commented positions and preserves extra classes", () => {
		const { fullConf } = loadConfigWithModules([{ module: "clock", position: "side_left extra" }]);
		expect(fullConf.modulePositions).toEqual(["top_bar", "lower_third", "side_left extra"]);
		expect(Log.warn).not.toHaveBeenCalled();
	});

	it("keeps config __dirname relative to the process working directory", () => {
		const previousConfigurationFile = global.configuration_file;
		const configFilename = `${process.cwd()}/tests/configs/dirname-test.js`;
		global.configuration_file = configFilename;
		vi.spyOn(fs, "readFileSync").mockImplementationOnce(() => "module.exports = { modules: [], configDir: __dirname };");

		try {
			expect(loadConfig().fullConf.configDir).toBe(".");
		} finally {
			if (previousConfigurationFile === undefined) {
				delete global.configuration_file;
			} else {
				global.configuration_file = previousConfigurationFile;
			}
		}
	});

	it("keeps dollar signs in the values of environment variables", () => {
		const previousConfigurationFile = global.configuration_file;
		global.configuration_file = `${process.cwd()}/tests/configs/dollar-test.js`;
		vi.stubEnv("SECRET_DOLLAR_TEST", "pa$$word$&");
		vi.stubEnv("PLAIN_DOLLAR_TEST", "a$$b");
		vi.spyOn(fs, "readFileSync").mockImplementationOnce(() => "module.exports = { modules: [], secret: \"${SECRET_DOLLAR_TEST}\", plain: \"${PLAIN_DOLLAR_TEST}\" };");

		try {
			const { fullConf, redactedConf } = loadConfig();

			expect(fullConf.secret).toBe("pa$$word$&");
			expect(fullConf.plain).toBe("a$$b");
			expect(redactedConf.secret).toBe("**SECRET_DOLLAR_TEST**");
			expect(redactedConf.plain).toBe("a$$b");
		} finally {
			vi.unstubAllEnvs();
			if (previousConfigurationFile === undefined) {
				delete global.configuration_file;
			} else {
				global.configuration_file = previousConfigurationFile;
			}
		}
	});

	it("throws when modules is not an array", () => {
		expectConfigErrorForModules("not-an-array", "modules must be an array");
		expect(Log.error).not.toHaveBeenCalled();
	});

	it("throws when module field is missing or not a string", () => {
		expectConfigErrorForModules([{ module: 123, position: "top_bar" }], "module: must be a string");
		expect(Log.error).not.toHaveBeenCalled();
	});

	it("warns for unknown positions without exiting", () => {
		expect(() => {
			loadConfigWithModules([{ module: "clock", position: "made_up_region" }]);
		}).not.toThrow();
		expect(process.exit).not.toHaveBeenCalled();
		expect(Log.warn).toHaveBeenCalled();
		expect(Log.warn.mock.calls[0][0]).toContain("uses unknown position");
	});

	it("continues and warns when the optional env file cannot be loaded", () => {
		const tempDir = fs.mkdtempSync(path.join(process.cwd(), "tests/configs/utils-"));
		const configFilename = path.join(tempDir, "custom.config.js");
		fs.mkdirSync(path.join(tempDir, "custom.config.env"));

		try {
			expect(() => loadConfigWithModules([], configFilename)).not.toThrow();
			expect(Log.warn).toHaveBeenCalledWith(expect.stringContaining("Could not load optional environment file"));
		} finally {
			fs.rmSync(tempDir, { recursive: true, force: true });
		}
	});

	it("reports a config file without module.exports", () => {
		const previousConfigurationFile = global.configuration_file;
		global.configuration_file = `${process.cwd()}/tests/configs/no-exports-test.js`;
		vi.spyOn(fs, "readFileSync").mockImplementationOnce(() => "let config = { modules: [] };");

		try {
			loadConfig();

			expect(Log.error).toHaveBeenCalledWith(expect.stringContaining("missing module.exports"));
		} finally {
			if (previousConfigurationFile === undefined) {
				delete global.configuration_file;
			} else {
				global.configuration_file = previousConfigurationFile;
			}
		}
	});

	it("reports config lint errors before evaluating the config", () => {
		const previousConfigurationFile = global.configuration_file;
		const configFilename = `${process.cwd()}/tests/configs/invalid-test.js`;
		global.configuration_file = configFilename;
		vi.spyOn(fs, "readFileSync").mockImplementationOnce(() => "module.exports = { modules: [ };");

		try {
			expect(() => loadConfig()).toThrow(/Line 1 column 31/);
		} finally {
			if (previousConfigurationFile === undefined) {
				delete global.configuration_file;
			} else {
				global.configuration_file = previousConfigurationFile;
			}
		}
	});
});
