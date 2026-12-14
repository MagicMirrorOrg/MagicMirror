const fs = require("node:fs");
const { expect } = require("playwright/test");
const helpers = require("./helpers/global-setup");

describe("config with variables and secrets", () => {
	const configFile = `config/security-test-${process.pid}.js`;
	const configEnvFile = configFile.replace(/\.js$/, ".env");
	const publicScript = `config/public-test-${process.pid}.js`;

	beforeAll(async () => {
		fs.copyFileSync("tests/configs/config_variables.js", configFile);
		fs.copyFileSync("tests/configs/config_variables.env", configEnvFile);
		fs.writeFileSync(publicScript, "globalThis.publicConfigScriptLoaded = true;\n");
		await helpers.startApplication(configFile);
	});

	afterAll(async () => {
		await helpers.stopApplication();
		fs.rmSync(configFile, { force: true });
		fs.rmSync(configEnvFile, { force: true });
		fs.rmSync(publicScript, { force: true });
	});

	it("config.language should be \"de\"", () => {
		expect(global.config.language).toBe("de");
	});

	it("config.loglevel should be [\"ERROR\", \"LOG\", \"WARN\", \"INFO\"]", () => {
		expect(global.config.logLevel).toStrictEqual(["ERROR", "LOG", "WARN", "INFO"]);
	});

	it("config.ipWhitelist should be [\"::ffff:127.0.0.1\", \"::1\", \"127.0.0.1\", \"192.168.0.0/16\", \"172.16.0.0/12\"]", () => {
		expect(global.config.ipWhitelist).toStrictEqual(["::ffff:127.0.0.1", "::1", "127.0.0.1", "192.168.0.0/16", "172.16.0.0/12"]);
	});

	it("config.timeFormat should be 12", () => {
		expect(global.config.timeFormat).toBe(12); // default is 24
	});

	it("/config endpoint should show redacted secrets", async () => {
		const res = await fetch(`http://localhost:${global.config.port}/config`);
		expect(res.status).toBe(200);
		const cfg = await res.json();
		expect(cfg.ipWhitelist).toStrictEqual(["**SECRET_IP2**", "::**SECRET_IP3**", "**SECRET_IP1**", "192.168.0.0/16", "172.16.0.0/12"]);
	});

	it.each([
		"/config/config.js",
		"/config/config.env",
		"/config//config.js",
		"/config/config%2ejs",
		"/config/%63onfig.js",
		"/config/x/..%2fconfig.env",
		"/config/CONFIG%2EJS",
		"/config/config.js.",
		"/config/config.js%20",
		`/config/${configFile.split("/").at(-1)}`,
		`/config/${configEnvFile.split("/").at(-1)}`
	])("%s should deliver 404", async (url) => {
		const res = await fetch(`http://localhost:${global.config.port}${url}`);
		expect(res.status).toBe(404);
	});

	it("/config/config.js.sample should remain available", async () => {
		const res = await fetch(`http://localhost:${global.config.port}/config/config.js.sample`);
		expect(res.status).toBe(200);
		expect(res.headers.get("Cross-Origin-Resource-Policy")).toBe("same-origin");
	});

	it("unrelated JavaScript files should remain available", async () => {
		const res = await fetch(`http://localhost:${global.config.port}/${publicScript}`);
		expect(res.status).toBe(200);
		expect(await res.text()).toContain("publicConfigScriptLoaded");
	});
});

describe("calendar with secrets", () => {
	let page;

	beforeAll(async () => {
		await helpers.startApplication("tests/configs/config_variables.js");
		await helpers.getDocument();
		page = helpers.getPage();
	});

	afterAll(async () => {
		await helpers.stopApplication();
	});

	it("should have the default of 10 entries in both calendars (see issue #4264)", async () => {
		const locator = page.locator(".calendar .event");
		await expect(locator).toHaveCount(20);
	});

});
