describe("newsfeed update broadcast", () => {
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

	// Every socket message is deserialized, so the module gets new objects on every fetch.
	const receive = (days) => newsfeed.generateFeed({
		"0:0": days.map((day) => ({ title: `News ${day}`, description: "", url: `https://example.com/${day}`, pubdate: `2026-01-0${day}T12:00:00.000Z`, hash: `hash-${day}` }))
	});

	it("should not broadcast an update when a fetch returns the same items", () => {
		receive([1, 2]);
		newsfeed.sendNotification.mockClear();

		receive([1, 2]);

		expect(newsfeed.sendNotification).not.toHaveBeenCalled();
	});

	it("should broadcast only the items that are new", () => {
		receive([1, 2]);
		newsfeed.sendNotification.mockClear();

		receive([1, 2, 3]);

		expect(newsfeed.sendNotification).toHaveBeenCalledExactlyOnceWith("NEWS_FEED_UPDATE", { items: [expect.objectContaining({ title: "News 3" })] });
	});
});
