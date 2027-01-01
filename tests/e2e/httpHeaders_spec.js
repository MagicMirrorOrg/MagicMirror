import * as helpers from "./helpers/global-setup.mjs";

describe("httpHeaders defaults", () => {
	beforeAll(async () => {
		await helpers.startApplication("tests/configs/empty_ipWhiteList.js");
	});

	afterAll(async () => {
		await helpers.stopApplication();
	});

	// With helmet's default `no-referrer`, browsers send `Origin: null` on same-origin form POSTs,
	// which the same-origin check in ip_access_control rejects (#4362)
	it("should send a same-origin Referrer-Policy", async () => {
		const port = global.testPort || 8080;
		const res = await fetch(`http://localhost:${port}`);
		expect(res.status).toBe(200);
		expect(res.headers.get("referrer-policy")).toBe("same-origin");
	});
});
