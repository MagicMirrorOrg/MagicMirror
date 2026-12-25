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

});
