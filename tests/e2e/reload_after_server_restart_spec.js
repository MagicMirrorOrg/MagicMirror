import * as helpers from "./helpers/global-setup.mjs";

describe("reloadAfterServerRestart", () => {
	let page;

	beforeEach(async () => {
		await helpers.startApplication("tests/configs/reload_after_server_restart.js");
		await helpers.getDocument();
		page = helpers.getPage();
		// Wait until the startup time of the server is known
		await page.waitForResponse("**/startup");
		await page.evaluate(() => {
			window.notReloaded = true;
		});
	});

	afterEach(async () => {
		await helpers.stopApplication();
	});

	it("should reload the page when the startup time has changed", async () => {
		await page.route("**/startup", (route) => route.fulfill({ status: 200, body: "another startup time" }), { times: 1 });

		await page.waitForEvent("load");

		expect(await page.evaluate(() => window.notReloaded)).toBeUndefined();
	});

	it("should not reload the page when a proxy responds with an error", async () => {
		await page.route("**/startup", (route) => route.fulfill({ status: 502, body: "Bad Gateway" }));
		await page.waitForResponse("**/startup");
		await page.waitForResponse("**/startup");

		expect(await page.evaluate(() => window.notReloaded)).toBe(true);
	});
});
