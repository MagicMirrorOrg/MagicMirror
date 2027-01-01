import { expect } from "playwright/test";
import * as helpers from "./helpers/global-setup.mjs";

describe("Custom foreignModulesDir", () => {
	let page;

	beforeAll(async () => {
		await helpers.startApplication("tests/configs/foreign_modules_dir.js");
		await helpers.getDocument();
		page = helpers.getPage();
	});

	afterAll(async () => {
		await helpers.stopApplication();
	});

	it("should load modules from the configured directory", async () => {
		await expect(page.locator(".foreignModule .module-content")).toHaveText("Loaded from the foreign modules directory");
	});

	it("should respond with a CSS content type for missing stylesheets", async () => {
		const res = await fetch("http://localhost:8080/tests/foreign_modules/foreignModule/missing.css");

		expect(res.status).toBe(404);
		expect(res.headers.get("content-type")).toMatch(/^text\/css/);
	});
});
