import dns from "node:dns";
import ipaddr from "ipaddr.js";
import undici from "undici";
import NodeHelper from "node_helper";
import Log from "logger";
import NewsfeedFetcher from "./newsfeedfetcher.js";

const DEFAULT_FEED = { url: "https://rss.nytimes.com/services/xml/rss/nyt/HomePage.xml", encoding: "UTF-8" };

const expandSecretPlaceholders = (value) => (typeof value === "string"
	? value.replaceAll(/\*\*(SECRET_[^*]+)\*\*/g, (placeholder, name) => process.env[name] || placeholder)
	: value);

export default NodeHelper.create({
	// Override start method.
	start () {
		Log.log(`Starting node helper for: ${this.name}`);
		this.fetchers = new Map();
		this.feeds = new Map();
	},

	/**
	 * Returns server-side feeds matched to their browser-visible module and feed IDs.
	 * @returns {{ feedId: string, feed: object, config: object }[]} Configured feed entries.
	 */
	getConfiguredFeeds () {
		const serverModules = global.config?.modules || [];
		const browserModules = global.configRedacted?.modules || serverModules;
		const isActiveModule = (moduleConfig) => moduleConfig.module !== undefined && (moduleConfig.position === undefined || global.config.modulePositions.includes(moduleConfig.position));
		const activeServerModules = serverModules.filter(isActiveModule);
		const activeBrowserModules = browserModules.filter(isActiveModule);

		return activeBrowserModules.flatMap((browserModule, moduleIndex) => {
			const serverModule = activeServerModules[moduleIndex];
			if (browserModule.disabled === true || browserModule.module?.split("/").at(-1) !== this.name) return [];
			if (!serverModule || serverModule.disabled === true || serverModule.module !== browserModule.module) {
				Log.warn(`Cannot match browser and server configuration for newsfeed ${moduleIndex}`);
				return [];
			}

			const browserConfig = browserModule.config || {};
			const serverConfig = serverModule.config || {};
			const browserFeeds = browserConfig.feeds === undefined ? [DEFAULT_FEED] : browserConfig.feeds;
			const serverFeeds = serverConfig.feeds === undefined ? [DEFAULT_FEED] : serverConfig.feeds;
			const feedsMatch = Array.isArray(browserFeeds) && Array.isArray(serverFeeds)
			  && browserFeeds.length === serverFeeds.length
			  && browserFeeds.every((feed, feedIndex) => expandSecretPlaceholders(feed?.url) === serverFeeds[feedIndex]?.url);
			if (!feedsMatch) {
				Log.warn(`Cannot match browser and server feeds for newsfeed ${moduleIndex}`);
				return [];
			}

			const urls = new Set();
			return serverFeeds.flatMap((feed, feedIndex) => {
				if (!feed || typeof feed !== "object" || urls.has(feed.url)) return [];
				urls.add(feed.url);
				return [{ feedId: `${moduleIndex}:${feedIndex}`, feed, config: serverConfig }];
			});
		});
	},

	// Override socketNotificationReceived received.
	socketNotificationReceived (notification, payload) {
		if (notification === "GET_FEEDS") {
			for (const { feedId, feed, config } of this.getConfiguredFeeds()) {
				if (!this.feeds.has(feedId)) this.createFetcher(feed, config, feedId);
			}
			this.broadcastFeeds();
		} else if (notification === "CHECK_ARTICLE_URL" && typeof payload === "string") {
			this.checkArticleUrl(payload);
		}
	},

	/**
	 * Checks whether a URL can be displayed in an iframe by inspecting
	 * X-Frame-Options and Content-Security-Policy headers server-side.
	 * @param {string} url The article URL to check.
	 * @returns {null} sendSocketNotification
	 */
	async checkArticleUrl (url) {
		try {
			// 1. Parse URL
			let parsed;
			try {
				parsed = new URL(url);
			} catch {
				return this.sendSocketNotification("ARTICLE_URL_STATUS", { url, canFrame: false });
			}

			// 2. Protocol validation
			if (!["http:", "https:"].includes(parsed.protocol)) {
				return this.sendSocketNotification("ARTICLE_URL_STATUS", { url, canFrame: false });
			}

			// 3. Block localhost hostname
			if (parsed.hostname.toLowerCase() === "localhost") {
				return this.sendSocketNotification("ARTICLE_URL_STATUS", { url, canFrame: false });
			}

			// 4. DNS lookup + IP range validation
			const { address, family } = await dns.promises.lookup(parsed.hostname);
			if (ipaddr.process(address).range() !== "unicast") {
				Log.warn(`SSRF blocked in checkArticleUrl: ${url}`);
				return this.sendSocketNotification("ARTICLE_URL_STATUS", { url, canFrame: false });
			}

			// 5. Pin IP to prevent DNS rebinding
			const dispatcher = new undici.Agent({
				connect: {
					lookup: (_h, _o, cb) => {
						process.nextTick(() => cb(null, [{ address, family }]));
					}
				}
			});

			// 6. Make request with pinned IP
			const response = await undici.fetch(url, { dispatcher, method: "HEAD" });
			const xfo = response.headers.get("x-frame-options");
			const csp = response.headers.get("content-security-policy");
			const blockedByXFO = xfo && ["deny", "sameorigin"].includes(xfo.toLowerCase().trim());
			const blockedByCSP = csp && (/frame-ancestors\s+['"]?none['"]?/).test(csp);

			this.sendSocketNotification("ARTICLE_URL_STATUS", { url, canFrame: !blockedByXFO && !blockedByCSP });
		} catch {
			this.sendSocketNotification("ARTICLE_URL_STATUS", { url, canFrame: true });
		}
	},

	/**
	 * Creates a fetcher for a new feed if it doesn't exist yet.
	 * Otherwise it reuses the existing one.
	 * @param {object} feed The feed object
	 * @param {object} config The configuration object
	 * @param {string} feedId The public feed identifier
	 */
	createFetcher (feed, config, feedId) {
		const url = feed.url || "";
		if (typeof url !== "string") {
			this.sendSocketNotification("NEWSFEED_ERROR", { error_type: "MODULE_ERROR_MALFORMED_URL" });
			return;
		}
		const encoding = feed.encoding || "UTF-8";
		const reloadInterval = feed.reloadInterval || config.reloadInterval || 5 * 60 * 1000;

		try {
			new URL(url);
		} catch {
			Log.error(`Error: Malformed newsfeed URL for ${feedId}`);
			this.sendSocketNotification("NEWSFEED_ERROR", { error_type: "MODULE_ERROR_MALFORMED_URL" });
			return;
		}

		const existingFetcher = this.fetchers.get(url);
		let fetcher = existingFetcher;
		if (!fetcher) {
			Log.log(`Create new newsfetcher for ${feedId} - Interval: ${reloadInterval}`);
			fetcher = new NewsfeedFetcher(url, reloadInterval, encoding, config.logFeedWarnings, config.allowedBasicHtmlTags);

			fetcher.onReceive(() => {
				this.broadcastFeeds();
			});

			fetcher.onError((fetcher, errorInfo) => {
				Log.error(`Error: Could not fetch newsfeed ${feedId}: `, errorInfo.translationKey);
				this.sendSocketNotification("NEWSFEED_ERROR", {
					error_type: errorInfo.translationKey
				});
			});

			this.fetchers.set(url, fetcher);
		} else {
			Log.log(`Use existing newsfetcher for ${feedId}`);
			fetcher.setReloadInterval(reloadInterval);
		}

		this.feeds.set(feedId, fetcher);
		if (!existingFetcher) fetcher.startFetch();
	},

	/**
	 * Creates an object with all feed items of the different registered feeds,
	 * and broadcasts these using sendSocketNotification.
	 */
	broadcastFeeds () {
		const feeds = {};
		for (const [feedId, fetcher] of this.feeds) {
			feeds[feedId] = fetcher.items;
		}
		this.sendSocketNotification("NEWS_ITEMS", feeds);
	}
});
