import fs from "node:fs";
import { expect } from "playwright/test";
import * as helpers from "../helpers/global-setup.mjs";

const runTests = () => {
	let page;

	describe("Default configuration", () => {
		beforeAll(async () => {
			await helpers.startApplication("tests/configs/modules/newsfeed/default.js");
			await helpers.getDocument();
			page = helpers.getPage();
		});

		it("should show the newsfeed title", async () => {
			await expect(page.locator(".newsfeed .newsfeed-source")).toContainText("Rodrigo Ramirez Blog");
		});

		it("should show the newsfeed article", async () => {
			await expect(page.locator(".newsfeed .newsfeed-title")).toContainText("QPanel");
		});

		it("should NOT show the newsfeed description", async () => {
			await page.locator(".newsfeed").waitFor({ state: "visible" });
			await expect(page.locator(".newsfeed .newsfeed-desc")).toHaveCount(0);
		});
	});

	describe("Custom configuration", () => {
		beforeAll(async () => {
			await helpers.startApplication("tests/configs/modules/newsfeed/prohibited_words.js");
			await helpers.getDocument();
			page = helpers.getPage();
		});

		it("should not show articles with prohibited words", async () => {
			await expect(page.locator(".newsfeed .newsfeed-title")).toContainText("Problema VirtualBox");
		});

		it("should show the newsfeed description", async () => {
			const locator = page.locator(".newsfeed .newsfeed-desc");
			await expect(locator).toBeVisible();
			const text = await locator.textContent();
			expect(text).toMatch(/\S/);
		});
	});

	describe("Basic HTML tags", () => {
		beforeAll(async () => {
			await helpers.startApplication("tests/configs/modules/newsfeed/basic_html.js");
			await helpers.getDocument();
			page = helpers.getPage();
		});

		it("should render allowlisted formatting tags in title and description", async () => {
			await expect(page.locator(".newsfeed .newsfeed-desc")).toBeVisible();
			const descHtml = await page.locator(".newsfeed .newsfeed-desc").innerHTML();
			expect(descHtml).toContain("<em>");
			expect(descHtml).toContain("<strong>");
			expect(descHtml).toContain("<u>");
			const titleHtml = await page.locator(".newsfeed .newsfeed-title").innerHTML();
			expect(titleHtml).toContain("<em>");
		});

		it("should strip disallowed HTML and not execute injected scripts", async () => {
			const descHtml = await page.locator(".newsfeed .newsfeed-desc").innerHTML();
			expect(descHtml).not.toContain("<script");
			expect(descHtml).not.toContain("onerror");
			const xss = await page.evaluate(() => window.__newsfeedXss);
			expect(xss).toBeUndefined();
		});
	});

	describe("Check leaking HTML tags allowedBasicHtmlTags = []", () => {
		beforeAll(async () => {
			await helpers.startApplication("tests/configs/modules/newsfeed/leak_html1.js");
			await helpers.getDocument();
			page = helpers.getPage();
		});

		it("should strip disallowed HTML and not execute injected scripts", async () => {
			const titleHtml = await page.locator(".newsfeed .newsfeed-title").innerHTML();
			expect(titleHtml).toContain("Breaking news");
			expect(titleHtml).not.toContain("fetch");
		});

		it("should render feed entities as plain text with an empty allowlist", async () => {
			const description = page.locator(".newsfeed .newsfeed-desc");
			const descriptionHtml = await description.innerHTML();
			expect(descriptionHtml).toContain("A &amp; B");
			expect(await description.textContent()).toContain("A & B");
		});
	});

	describe("Check leaking HTML tags allowedBasicHtmlTags = [\"p\"]", () => {
		beforeAll(async () => {
			await helpers.startApplication("tests/configs/modules/newsfeed/leak_html2.js");
			await helpers.getDocument();
			page = helpers.getPage();
		});

		it("should strip disallowed HTML and not execute injected scripts", async () => {
			const titleHtml = await page.locator(".newsfeed .newsfeed-title").innerHTML();
			expect(titleHtml).toContain("Breaking news");
			expect(titleHtml).not.toContain("fetch");
		});
	});

	describe("Check leaking HTML tags allowedBasicHtmlTags = \"b\"", () => {
		beforeAll(async () => {
			await helpers.startApplication("tests/configs/modules/newsfeed/leak_html3.js");
			await helpers.getDocument();
			page = helpers.getPage();
		});

		it("should strip disallowed HTML and not execute injected scripts", async () => {
			const titleHtml = await page.locator(".newsfeed .newsfeed-title").innerHTML();
			expect(titleHtml).toContain("Breaking news");
			expect(titleHtml).not.toContain("fetch");
		});
	});

	describe("Invalid configuration", () => {
		beforeAll(async () => {
			await helpers.startApplication("tests/configs/modules/newsfeed/incorrect_url.js");
			await helpers.getDocument();
			page = helpers.getPage();
		});

		it("should show malformed url warning", async () => {
			await expect(page.locator(".newsfeed .small")).toContainText("Error in the Newsfeed module. Malformed url.");
		});
	});

	describe("Ignore items", () => {
		beforeAll(async () => {
			await helpers.startApplication("tests/configs/modules/newsfeed/ignore_items.js");
			await helpers.getDocument();
			page = helpers.getPage();
		});

		it("should show empty items info message", async () => {
			await expect(page.locator(".newsfeed .small")).toContainText("No news at the moment.");
		});
	});
};

describe("Newsfeed module > Notifications", () => {
	let page;

	afterAll(async () => {
		await helpers.stopApplication();
	});

	/**
	 * Helper: call notificationReceived on the newsfeed module directly.
	 * @param {object} p - playwright page
	 * @param {string} notification - notification name
	 * @param {object} payload - notification payload
	 * @returns {Promise<void>} resolves when the notification has been dispatched
	 */
	const notify = (p, notification, payload = {}) => p.evaluate(
		({ n, pl }) => {
			const nf = MM.getModules().find((m) => m.name === "newsfeed");
			nf.notificationReceived(n, pl, nf);
		},
		{ n: notification, pl: payload }
	);

	beforeAll(async () => {
		await helpers.startApplication("tests/configs/modules/newsfeed/notifications.js");
		await helpers.getDocument();
		page = helpers.getPage();
		await expect(page.locator(".newsfeed .newsfeed-title")).toBeVisible();
	});

	it("ARTICLE_NEXT should show the next article", async () => {
		const title1 = await page.locator(".newsfeed .newsfeed-title").textContent();
		await notify(page, "ARTICLE_NEXT");
		await expect(page.locator(".newsfeed .newsfeed-title")).not.toContainText(title1.trim());
	});

	it("ARTICLE_PREVIOUS should return to the previous article", async () => {
		// Start at article 0, go to article 1, then back
		await page.evaluate(() => {
			const nf = MM.getModules().find((m) => m.name === "newsfeed");
			nf.activeItem = 0;
			nf.resetDescrOrFullArticleAndTimer();
			nf.updateDom(0);
		});
		await expect(page.locator(".newsfeed .newsfeed-title")).toContainText("QPanel");
		const title0 = await page.locator(".newsfeed .newsfeed-title").textContent();

		await notify(page, "ARTICLE_NEXT");
		await expect(page.locator(".newsfeed .newsfeed-title")).not.toContainText(title0.trim());

		await notify(page, "ARTICLE_PREVIOUS");
		await expect(page.locator(".newsfeed .newsfeed-title")).toContainText(title0.trim());
	});

	it("ARTICLE_NEXT should wrap around from the last article to the first", async () => {
		// Jump to the last article
		await page.evaluate(() => {
			const nf = MM.getModules().find((m) => m.name === "newsfeed");
			nf.activeItem = nf.newsItems.length - 1;
			nf.resetDescrOrFullArticleAndTimer();
			nf.updateDom(0);
		});
		await expect(page.locator(".newsfeed .newsfeed-title")).toBeVisible();
		const titleLast = await page.locator(".newsfeed .newsfeed-title").textContent();

		await notify(page, "ARTICLE_NEXT");
		await expect(page.locator(".newsfeed .newsfeed-title")).not.toContainText(titleLast.trim());

		// activeItem should now be 0
		const activeItem = await page.evaluate(() => MM.getModules().find((m) => m.name === "newsfeed").activeItem);
		expect(activeItem).toBe(0);
	});

	it("ARTICLE_PREVIOUS should wrap around from the first article to the last", async () => {
		await page.evaluate(() => {
			const nf = MM.getModules().find((m) => m.name === "newsfeed");
			nf.activeItem = 0;
			nf.resetDescrOrFullArticleAndTimer();
		});
		await notify(page, "ARTICLE_PREVIOUS");

		const activeItem = await page.evaluate(() => {
			const nf = MM.getModules().find((m) => m.name === "newsfeed");
			return { activeItem: nf.activeItem, total: nf.newsItems.length };
		});
		expect(activeItem.activeItem).toBe(activeItem.total - 1);
	});

	it("ARTICLE_INFO_REQUEST should respond with title, source, date, desc and raw url", async () => {
		await page.evaluate(() => {
			const nf = MM.getModules().find((m) => m.name === "newsfeed");
			nf.activeItem = 0;
			nf.resetDescrOrFullArticleAndTimer();
		});

		const info = await page.evaluate(() => new Promise((resolve, reject) => {
			const timer = setTimeout(() => reject(new Error("ARTICLE_INFO_RESPONSE timeout")), 3000);
			const origSend = MM.sendNotification.bind(MM);
			MM.sendNotification = (n, p, s) => {
				if (n === "ARTICLE_INFO_RESPONSE") {
					clearTimeout(timer);
					MM.sendNotification = origSend;
					resolve(p);
				}
				return origSend(n, p, s);
			};
			const nf = MM.getModules().find((m) => m.name === "newsfeed");
			nf.notificationReceived("ARTICLE_INFO_REQUEST", {}, nf);
		}));

		expect(info).toHaveProperty("title");
		expect(info).toHaveProperty("source");
		expect(info).toHaveProperty("date");
		expect(info).toHaveProperty("desc");
		expect(info).toHaveProperty("url");
		expect(info.title).toBe("QPanel 0.13.0");
		expect(info.source).toBe("Rodrigo Ramirez Blog");
		// URL must be the raw article URL, not a CORS proxy URL
		expect(info.url).toMatch(/^https?:\/\//);
		expect(info.url).not.toContain("localhost");
	});

	it("ARTICLE_LESS_DETAILS should reset the full article view", async () => {
		// Simulate full article view being active
		await page.evaluate(() => {
			const nf = MM.getModules().find((m) => m.name === "newsfeed");
			nf.config.showFullArticle = true;
			nf.articleFrameCheckPending = false;
			nf.articleUnavailable = false;
		});

		await notify(page, "ARTICLE_LESS_DETAILS");

		const state = await page.evaluate(() => {
			const nf = MM.getModules().find((m) => m.name === "newsfeed");
			return { showFullArticle: nf.config.showFullArticle };
		});
		expect(state.showFullArticle).toBe(false);
		// Normal newsfeed title should be visible again
		await expect(page.locator(".newsfeed .newsfeed-title")).toBeVisible();
	});
});

describe("Newsfeed module", () => {
	afterAll(async () => {
		await helpers.stopApplication();
	});

	runTests();
});

describe("Newsfeed secret URLs", () => {
	afterAll(async () => {
		await helpers.stopApplication();
		vi.unstubAllEnvs();
	});

	it("shows multiple feeds while broadcasting only feed IDs", async () => {
		vi.stubEnv("SECRET_NEWSFEED_URL", "http://localhost:8080/tests/mocks/newsfeed_test.xml?key=private-url");
		vi.stubEnv("SECRET_NEWSFEED_TOKEN", "private-token");
		await helpers.startApplication("tests/configs/modules/newsfeed/secret_ids.js");
		await helpers.getDocument();
		const page = helpers.getPage();
		await page.waitForFunction(() => MM.getModules().filter((item) => item.name === "newsfeed").length === 2);
		await expect(page.locator("#module_1_newsfeed .newsfeed-source")).toContainText("First feed");
		await expect(page.locator("#module_2_newsfeed .newsfeed-source")).toContainText("Second feed");
		const feeds = await page.evaluate(() => new Promise((resolve, reject) => {
			const module = MM.getModules().find((item) => item.identifier === "module_1_newsfeed");
			const socket = module.socket().socket;
			const timer = setTimeout(() => reject(new Error("NEWS_ITEMS timeout")), 3000);
			socket.once("NEWS_ITEMS", (payload) => {
				clearTimeout(timer);
				resolve(payload);
			});
			module.sendSocketNotification("GET_FEEDS");
		}));

		expect(Object.keys(feeds)).toEqual(expect.arrayContaining(["1:0", "2:0"]));
		expect(JSON.stringify(feeds)).not.toContain("private-url");
		expect(JSON.stringify(feeds)).not.toContain("private-token");
	});
});

describe("Newsfeed module located in config directory", () => {
	beforeAll(() => {
		fs.cpSync(`${global.root_path}/${global.defaultModulesDir}/newsfeed`, `${global.root_path}/config/newsfeed`, { recursive: true });
		fs.renameSync(`${global.root_path}/${global.defaultModulesDir}/newsfeed`, `${global.root_path}/${global.defaultModulesDir}/newsfeed1`);
		process.env.MM_MODULES_DIR = "config";
	});

	afterAll(async () => {
		await helpers.stopApplication();
		fs.renameSync(`${global.root_path}/${global.defaultModulesDir}/newsfeed1`, `${global.root_path}/${global.defaultModulesDir}/newsfeed`);
	});

	runTests();
});
