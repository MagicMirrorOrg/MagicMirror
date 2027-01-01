describe("newsfeed item limit", () => {
	const feedUrl = "https://example.com/feed";
	let newsfeed;

	beforeEach(async () => {
		vi.resetModules();
		global.Module = {
			register: vi.fn((name, moduleDefinition) => {
				newsfeed = moduleDefinition;
			})
		};

		await import("../../../../../defaultmodules/newsfeed/newsfeed.js");

		newsfeed.config = { ...newsfeed.defaults, feeds: [{ title: "Feed", url: feedUrl }] };
		newsfeed.data = { index: 0 };
		newsfeed.newsItems = [];
		newsfeed.sendNotification = vi.fn();
	});

	afterEach(() => {
		delete global.Module;
	});

	const createItem = (title, day) => ({ title, description: "", url: `https://example.com/${day}`, pubdate: `2026-01-0${day}T12:00:00.000Z`, hash: `hash-${day}` });

	it("should fill maxNewsItems with allowed items when prohibited items are newer", () => {
		newsfeed.config.maxNewsItems = 2;
		newsfeed.config.prohibitedWords = ["advert"];

		newsfeed.generateFeed({
			"0:0": [createItem("Advert A", 5), createItem("Advert B", 4), createItem("News C", 3), createItem("News D", 2), createItem("News E", 1)]
		});

		expect(newsfeed.newsItems.map((item) => item.title)).toEqual(["News C", "News D"]);
	});

	it.each([
		["title", "News", "Text [ad]"],
		["description", "News [ad]", "Text"],
		["both", "News", "Text"],
		[true, "News", "Text"]
	])("should remove end tags according to removeEndTags %s", (removeEndTags, title, description) => {
		Object.assign(newsfeed.config, { removeEndTags, endTags: [" [ad]"] });
		newsfeed.isShowingDescription = true;

		newsfeed.generateFeed({
			"0:0": [{ ...createItem("News [ad]", 1), description: "Text [ad]" }]
		});

		expect(newsfeed.newsItems[0]).toMatchObject({ title, description });
	});

	it("should remove tags from descriptions that are hidden at first", () => {
		Object.assign(newsfeed.config, { removeStartTags: "both", startTags: ["[live] "], removeEndTags: "both", endTags: [" [ad]"] });
		newsfeed.isShowingDescription = false;

		newsfeed.generateFeed({
			"0:0": [{ ...createItem("[live] News [ad]", 2), description: "[live] Text [ad]" }, createItem("No description", 1)]
		});

		expect(newsfeed.newsItems[0]).toMatchObject({ title: "News", description: "Text" });
		expect(newsfeed.newsItems[1].description).toBe("");
	});

	it("should allow per-feed ignoreOldItems: false to override module ignoreOldItems: true", () => {
		vi.useFakeTimers();
		try {
			vi.setSystemTime(new Date("2026-01-10T12:00:00.000Z"));
			newsfeed.config.ignoreOldItems = true;
			newsfeed.config.ignoreOlderThan = 24 * 60 * 60 * 1000;
			newsfeed.config.feeds = [
				{ title: "Default Feed", url: feedUrl },
				{ title: "Archive Feed", url: `${feedUrl}/archive`, ignoreOldItems: false }
			];

			newsfeed.generateFeed({
				"0:0": [createItem("Old Default", 1)],
				"0:1": [createItem("Old Archive", 1)]
			});

			expect(newsfeed.newsItems.map((item) => item.title)).toEqual(["Old Archive"]);
		} finally {
			vi.useRealTimers();
		}
	});

	it("should allow per-feed ignoreOlderThan: 0 to override module ignoreOlderThan", () => {
		vi.useFakeTimers();
		try {
			vi.setSystemTime(new Date("2026-01-05T13:00:00.000Z"));
			newsfeed.config.ignoreOldItems = true;
			newsfeed.config.ignoreOlderThan = 24 * 60 * 60 * 1000;
			newsfeed.config.feeds = [
				{ title: "Default Feed", url: feedUrl },
				{ title: "Strict Feed", url: `${feedUrl}/strict`, ignoreOlderThan: 0 }
			];

			newsfeed.generateFeed({
				"0:0": [createItem("Recent Default", 5)],
				"0:1": [createItem("Recent Strict", 5)]
			});

			expect(newsfeed.newsItems.map((item) => item.title)).toEqual(["Recent Default"]);
		} finally {
			vi.useRealTimers();
		}
	});

	it("should fall back to module config when a per-feed property is null or undefined", () => {
		newsfeed.config.ignoreOldItems = true;
		newsfeed.config.feeds = [
			{ title: "Undefined Override", url: feedUrl, ignoreOldItems: undefined },
			{ title: "Null Override", url: `${feedUrl}/null`, ignoreOldItems: null }
		];

		expect(newsfeed.getFeedProperty("0:0", "ignoreOldItems")).toBe(true);
		expect(newsfeed.getFeedProperty("0:1", "ignoreOldItems")).toBe(true);
	});
});
