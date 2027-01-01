describe("newsfeed fetch errors", () => {
	const feedUrl = "https://example.com/feed";
	let newsfeed;

	beforeEach(async () => {
		vi.resetModules();
		global.Module = {
			register: vi.fn((name, moduleDefinition) => {
				newsfeed = moduleDefinition;
			})
		};
		global.moment = () => ({ fromNow: () => "now" });
		global.Log = { debug: vi.fn() };

		await import("../../../../../defaultmodules/newsfeed/newsfeed.js");

		newsfeed.config = { ...newsfeed.defaults, feeds: [{ title: "Feed", url: feedUrl }, { title: "Broken", url: "https://example.com/broken" }] };
		newsfeed.data = { index: 0 };
		newsfeed.newsItems = [];
		newsfeed.activeItem = 0;
		newsfeed.error = null;
		newsfeed.translate = vi.fn((key) => key);
		newsfeed.sendNotification = vi.fn();
		newsfeed.scheduleUpdateInterval = vi.fn();
		newsfeed.updateDom = vi.fn();
		newsfeed.loaded = false;
	});

	afterEach(() => {
		delete global.Module;
		delete global.moment;
		delete global.Log;
	});

	const receiveItems = () => newsfeed.socketNotificationReceived("NEWS_ITEMS", {
		"0:0": [{ title: "Headline", description: "", url: "https://example.com/1", pubdate: "2026-01-01T12:00:00.000Z", hash: "hash-1" }]
	});
	const receiveError = () => newsfeed.socketNotificationReceived("NEWSFEED_ERROR", { error_type: "MODULE_ERROR_CLIENT_ERROR" });

	it("should keep showing the news of other feeds when one feed fails", () => {
		receiveItems();

		receiveError();

		expect(newsfeed.getTemplateData()).toMatchObject({ loaded: true, title: "Headline" });
	});

	it("should show the error when there is no news to show", () => {
		receiveError();

		expect(newsfeed.getTemplateData()).toEqual({ error: "MODULE_ERROR_CLIENT_ERROR" });
		expect(newsfeed.scheduleUpdateInterval).toHaveBeenCalledTimes(1);
	});

	it("should replace the error as soon as the first news arrives", () => {
		receiveError();
		let shown;
		newsfeed.scheduleUpdateInterval = () => {
			shown = newsfeed.getTemplateData();
		};

		receiveItems();

		expect(shown).toMatchObject({ loaded: true, title: "Headline" });
	});

	it("should keep the error when only another newsfeed module gets news", () => {
		receiveError();

		newsfeed.socketNotificationReceived("NEWS_ITEMS", { "1:0": [{ title: "Other", pubdate: "2026-01-01T12:00:00.000Z", hash: "hash-2" }] });

		expect(newsfeed.getTemplateData()).toEqual({ error: "MODULE_ERROR_CLIENT_ERROR" });
	});

	it("should show the first headline after ARTICLE_PREVIOUS on an empty feed", () => {
		newsfeed.resetDescrOrFullArticleAndTimer = vi.fn();
		newsfeed.socketNotificationReceived("NEWS_ITEMS", { "0:0": [] });
		newsfeed.notificationReceived("ARTICLE_PREVIOUS");

		receiveItems();

		expect(newsfeed.getTemplateData()).toMatchObject({ loaded: true, title: "Headline" });
	});

	it("updates the display when its first items arrive after another module's items", () => {
		newsfeed.socketNotificationReceived("NEWS_ITEMS", { "1:0": [] });
		receiveItems();

		expect(newsfeed.updateDom).toHaveBeenCalledWith(newsfeed.config.animationSpeed);
	});
});
