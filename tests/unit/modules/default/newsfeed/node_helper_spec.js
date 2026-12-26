import { afterEach, describe, expect, it, vi } from "vitest";
import NewsfeedHelper from "../../../../../defaultmodules/newsfeed/node_helper.js";

const mocks = vi.hoisted(() => {
	const fetcherInstances = [];
	const loggerMock = {
		log: vi.fn(),
		warn: vi.fn(),
		error: vi.fn()
	};
	class MockNewsfeedFetcher {
		constructor (...args) {
			this.url = args[0];
			this.items = [];
			this.onReceiveCallback = undefined;
			this.onErrorCallback = undefined;
			this.setReloadInterval = vi.fn();
			this.broadcastItems = vi.fn();
			this.startFetch = vi.fn();
			fetcherInstances.push(this);
		}

		onReceive (callback) {
			this.onReceiveCallback = callback;
		}

		onError (callback) {
			this.onErrorCallback = callback;
		}
	}

	return { fetcherInstances, loggerMock, MockNewsfeedFetcher };
});

vi.mock("logger", () => ({ default: mocks.loggerMock }));
vi.mock("../../../../../defaultmodules/newsfeed/newsfeedfetcher.js", () => ({
	default: mocks.MockNewsfeedFetcher
}));

const originalConfig = global.config;
const originalRedactedConfig = global.configRedacted;

const loadNewsfeedNodeHelper = ({ modules = [], redactedModules = modules, modulePositions = [], cors = "disabled" } = {}) => {
	global.config = { cors, modulePositions, modules };
	global.configRedacted = { modules: redactedModules };
	mocks.fetcherInstances.length = 0;
	const helper = new NewsfeedHelper();
	helper.setName("newsfeed");
	helper.sendSocketNotification = vi.fn();
	helper.start();
	return { helper, fetcherInstances: mocks.fetcherInstances, loggerMock: mocks.loggerMock };
};

afterEach(() => {
	vi.resetAllMocks();
	vi.unstubAllEnvs();
	global.config = originalConfig;
	global.configRedacted = originalRedactedConfig;
});


describe("newsfeed node_helper", () => {
	it("resolves only active configured feeds using the browser's filtered module index", () => {
		const modules = [
			{ module: "clock", position: "invalid" },
			{ module: "clock" },
			{ module: "newsfeed", disabled: true, config: { feeds: [{ url: "https://disabled.example/feed" }] } },
			{ module: "folder/newsfeed", position: "top_bar", config: { feeds: [{ url: "https://example.com/feed" }] } }
		];
		const { helper } = loadNewsfeedNodeHelper({ modules, modulePositions: ["top_bar"] });

		expect(helper.getConfiguredFeeds()).toEqual([{
			feedId: "2:0",
			feed: { url: "https://example.com/feed" },
			config: { feeds: [{ url: "https://example.com/feed" }] }
		}]);
	});

	it("rejects feeds when browser and server configuration structures differ", () => {
		const modules = [{ module: "newsfeed", config: { feeds: [{ url: "https://one.example/feed" }, { url: "https://two.example/feed" }] } }];
		const redactedModules = [{ module: "newsfeed", config: { feeds: [{ url: "https://two.example/feed" }, { url: "https://one.example/feed" }] } }];
		const { helper } = loadNewsfeedNodeHelper({ modules, redactedModules });

		expect(helper.getConfiguredFeeds()).toEqual([]);
		expect(mocks.loggerMock.warn).toHaveBeenCalledWith("Cannot match browser and server feeds for newsfeed 0");
	});

	it("rejects malformed feed URLs without creating a fetcher", () => {
		const { helper, fetcherInstances } = loadNewsfeedNodeHelper();

		helper.createFetcher({ url: "not a URL" }, {}, "0:0");

		expect(fetcherInstances).toHaveLength(0);
		expect(helper.sendSocketNotification).toHaveBeenCalledWith("NEWSFEED_ERROR", {
			error_type: "MODULE_ERROR_MALFORMED_URL"
		});
	});

	it("creates and starts a fetcher with feed and module configuration", () => {
		const { helper, fetcherInstances } = loadNewsfeedNodeHelper();
		const config = {
			reloadInterval: 300000,
			logFeedWarnings: true,
			allowedBasicHtmlTags: ["em"]
		};

		helper.createFetcher({
			url: "https://example.com/feed.xml",
			encoding: "ISO-8859-1",
			reloadInterval: 120000
		}, config, "0:0");

		expect(fetcherInstances).toHaveLength(1);
		expect(fetcherInstances[0].startFetch).toHaveBeenCalledTimes(1);
		expect(helper.fetchers.get("https://example.com/feed.xml")).toBe(fetcherInstances[0]);
		expect(helper.feeds.get("0:0")).toBe(fetcherInstances[0]);
	});

	it("reuses a fetcher and updates its interval", () => {
		const { helper, fetcherInstances } = loadNewsfeedNodeHelper();
		const feed = { url: "https://example.com/feed.xml", reloadInterval: 60000 };

		helper.createFetcher(feed, {}, "0:0");
		helper.createFetcher({ ...feed, reloadInterval: 30000 }, {}, "1:0");

		expect(fetcherInstances).toHaveLength(1);
		expect(fetcherInstances[0].setReloadInterval).toHaveBeenCalledWith(30000);
		expect(fetcherInstances[0].broadcastItems).not.toHaveBeenCalled();
		expect(fetcherInstances[0].startFetch).toHaveBeenCalledTimes(1);
		expect(helper.feeds.get("0:0")).toBe(helper.feeds.get("1:0"));
	});

	it("registers all feeds from server configuration only once", () => {
		const modules = [{ module: "newsfeed", config: { feeds: [{ url: "https://example.com/?key=real-value" }] } }];
		const { helper, fetcherInstances } = loadNewsfeedNodeHelper({ modules });

		helper.socketNotificationReceived("ADD_FEED", { feed: { url: "https://attacker.example/feed" } });
		helper.socketNotificationReceived("GET_FEEDS");

		expect(fetcherInstances.map((fetcher) => fetcher.url)).toEqual(["https://example.com/?key=real-value"]);
		expect(fetcherInstances[0].startFetch).toHaveBeenCalledTimes(1);
	});

	it("registers duplicate URLs only once per module instance", () => {
		const feeds = [{ url: "https://example.com/feed" }, { title: "Duplicate", url: "https://example.com/feed" }];
		const modules = [{ module: "newsfeed", config: { feeds } }, { module: "newsfeed", config: { feeds } }];
		const { helper, fetcherInstances } = loadNewsfeedNodeHelper({ modules });
		helper.socketNotificationReceived("GET_FEEDS");

		expect([...helper.feeds.keys()]).toEqual(["0:0", "1:0"]);
		expect(fetcherInstances).toHaveLength(1);
	});

	it("does not expand article URL placeholders in socket responses", () => {
		vi.stubEnv("SECRET_TEST", "real-value");
		const { helper } = loadNewsfeedNodeHelper();
		global.configRedacted.modules = [{ module: "newsfeed", config: { feeds: [{ url: "https://example.com/?key=**SECRET_TEST**" }] } }];
		let receive;
		const socket = { onAny: (callback) => { receive = callback; } };
		helper.setSocketIO({ of: () => ({ on: (event, callback) => callback(socket) }) });

		receive("CHECK_ARTICLE_URL", { url: "invalid-**SECRET_TEST**" });
		expect(helper.sendSocketNotification).not.toHaveBeenCalled();
		receive("CHECK_ARTICLE_URL", "invalid-**SECRET_TEST**");

		expect(helper.sendSocketNotification).toHaveBeenCalledWith("ARTICLE_URL_STATUS", {
			url: "invalid-**SECRET_TEST**",
			canFrame: false
		});
	});

	it("broadcasts received feeds and forwards fetch errors", () => {
		const { helper, fetcherInstances } = loadNewsfeedNodeHelper();
		const feed = { url: "https://example.com/feed.xml" };
		helper.createFetcher(feed, {}, "0:0");
		const fetcher = fetcherInstances[0];
		fetcher.items = [{ title: "Headline" }];

		fetcher.onReceiveCallback();
		expect(helper.sendSocketNotification).toHaveBeenCalledWith("NEWS_ITEMS", {
			"0:0": [{ title: "Headline" }]
		});

		fetcher.onErrorCallback(fetcher, { message: "Parse failed", translationKey: "MODULE_ERROR_UNSPECIFIED" });
		expect(helper.sendSocketNotification).toHaveBeenCalledWith("NEWSFEED_ERROR", {
			error_type: "MODULE_ERROR_UNSPECIFIED"
		});
	});
});
