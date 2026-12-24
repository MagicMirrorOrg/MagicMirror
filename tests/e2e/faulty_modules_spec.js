import { expect } from "playwright/test";
import * as helpers from "./helpers/global-setup.mjs";

describe("Faulty modules", () => {
	let page;

	beforeAll(async () => {
		await helpers.startApplication("tests/configs/faulty_modules.js");
		await helpers.getDocument();
		page = helpers.getPage();
	});

	afterAll(async () => {
		await helpers.stopApplication();
	});

	it("should not stop other modules from starting and receiving notifications", async () => {
		await expect(page.locator(".notificationList .module-content")).toHaveText("ALL_MODULES_STARTED MODULE_DOM_CREATED DOM_OBJECTS_CREATED");
	});
});
