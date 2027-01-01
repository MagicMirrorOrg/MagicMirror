import { readFileSync } from "node:fs";
import nunjucks from "nunjucks";

const templateUrl = new URL("../../../../../defaultmodules/newsfeed/newsfeed.njk", import.meta.url);

describe("newsfeed article details", () => {
	const env = new nunjucks.Environment();
	env.addFilter("translate", (key) => key);

	let newsfeed;

	beforeEach(async () => {
		vi.resetModules();
		global.Module = { register: vi.fn((_name, def) => { newsfeed = def; }) };
		global.moment = Object.assign(() => ({ fromNow: () => "now" }), { locale: vi.fn() });
		global.Log = { info: vi.fn(), debug: vi.fn() };
		global.config = { language: "en" };
		global.document = { getElementsByClassName: () => [{ classList: { add: vi.fn(), remove: vi.fn() } }] };

		await import("../../../../../defaultmodules/newsfeed/newsfeed.js");

		Object.assign(newsfeed, {
			name: "newsfeed",
			config: { ...newsfeed.defaults, feeds: [{ title: "Feed", url: "https://example.com/feed" }] },
			data: { index: 0 },
			sendSocketNotification: vi.fn(),
			sendNotification: vi.fn(),
			scheduleUpdateInterval: vi.fn(),
			updateDom: vi.fn()
		});
		newsfeed.start();
		newsfeed.socketNotificationReceived("NEWS_ITEMS", {
			"0:0": [{ title: "Headline", description: "Article summary", url: "https://example.com/1", pubdate: "2026-01-01T12:00:00.000Z", hash: "hash-1" }]
		});
	});

	afterEach(() => {
		delete global.Module;
		delete global.moment;
		delete global.Log;
		delete global.config;
		delete global.document;
	});

	const render = () => env.renderString(readFileSync(templateUrl, "utf8"), newsfeed.getTemplateData());

	it("should show the description on the first ARTICLE_MORE_DETAILS and hide it on ARTICLE_LESS_DETAILS", () => {
		expect(render()).not.toContain("Article summary");

		newsfeed.notificationReceived("ARTICLE_MORE_DETAILS");
		expect(render()).toContain("Article summary");

		newsfeed.notificationReceived("ARTICLE_LESS_DETAILS");
		expect(render()).not.toContain("Article summary");
	});

	it("should show the description in list mode on ARTICLE_MORE_DETAILS", () => {
		newsfeed.config.showAsList = true;
		expect(render()).not.toContain("Article summary");

		newsfeed.notificationReceived("ARTICLE_MORE_DETAILS");
		expect(render()).toContain("Article summary");
	});

	it("should open the full article on the second ARTICLE_MORE_DETAILS", () => {
		newsfeed.showFullArticle = vi.fn();

		newsfeed.notificationReceived("ARTICLE_MORE_DETAILS");
		expect(newsfeed.showFullArticle).not.toHaveBeenCalled();

		newsfeed.notificationReceived("ARTICLE_MORE_DETAILS");
		expect(newsfeed.showFullArticle).toHaveBeenCalledTimes(1);
	});
});
