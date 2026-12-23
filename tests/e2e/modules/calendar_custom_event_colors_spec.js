import { expect } from "playwright/test";
import * as helpers from "../helpers/global-setup.mjs";

describe("Calendar custom event colors", () => {
	let page;

	beforeAll(async () => {
		await helpers.startApplication("tests/configs/modules/calendar/custom_event_colors.js");
		await helpers.getDocument();
		page = helpers.getPage();
	});

	it("should only change the text color of matching events", async () => {
		const customEvent = page.locator(".calendar .event", { hasText: "TestEventCustomEventIcon" });

		await expect(customEvent).toHaveCSS("color", "rgb(255, 0, 0)");
		await expect(customEvent).toHaveCSS("background-color", "rgb(0, 0, 255)");
		await expect(customEvent).toHaveCSS("border-top-color", "rgb(0, 255, 0)");
	});

	it("should use the calendar colors for other events", async () => {
		const otherEvent = page.locator(".calendar .event", { hasText: "TestEventBrandsTeslaIcon" });

		await expect(otherEvent).toHaveCSS("color", "rgb(0, 255, 0)");
		await expect(otherEvent).toHaveCSS("background-color", "rgb(0, 0, 255)");
		await expect(otherEvent).toHaveCSS("border-top-color", "rgb(0, 255, 0)");
	});
});
