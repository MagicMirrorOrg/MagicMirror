Module.register("newsfeed", {
	// Default module config.
	defaults: {
		feeds: [
			{
				title: "New York Times",
				url: "https://rss.nytimes.com/services/xml/rss/nyt/HomePage.xml",
				encoding: "UTF-8" //ISO-8859-1
			}
		],
		showAsList: false,
		showSourceTitle: true,
		showPublishDate: true,
		broadcastNewsFeeds: true,
		broadcastNewsUpdates: true,
		showDescription: false,
		showTitleAsUrl: false,
		wrapTitle: true,
		wrapDescription: true,
		truncDescription: true,
		lengthDescription: 400,
		hideLoading: false,
		reloadInterval: 5 * 60 * 1000, // every 5 minutes
		updateInterval: 10 * 1000,
		animationSpeed: 2.5 * 1000,
		maxNewsItems: 0, // 0 for unlimited
		ignoreOldItems: false,
		ignoreOlderThan: 24 * 60 * 60 * 1000, // 1 day
		removeStartTags: "",
		removeEndTags: "",
		startTags: [],
		endTags: [],
		prohibitedWords: [],
		scrollLength: 500,
		logFeedWarnings: false,
		dangerouslyDisableAutoEscaping: false,
		allowedBasicHtmlTags: []
	},

	// Define required scripts.
	getScripts () {
		return ["moment.js"];
	},

	//Define required styles.
	getStyles () {
		return ["newsfeed.css"];
	},

	// Define required translations.
	getTranslations () {
		// The translations for the default modules are defined in the core translation files.
		// Therefore we can just return false. Otherwise we should have returned a dictionary.
		// If you're trying to build your own module including translations, check out the documentation.
		return false;
	},

	// Define start sequence.
	start () {
		Log.info(`Starting module: ${this.name}`);

		// Set locale.
		moment.locale(globalThis.config.language);

		this.newsItems = [];
		this.loaded = false;
		this.error = null;
		this.activeItem = 0;
		this.scrollPosition = 0;
		this.articleIframe = null;
		this.articleContainer = null;
		this.articleFrameCheckPending = false;
		this.articleUnavailable = false;

		this.sendSocketNotification("GET_FEEDS");

		this.isShowingDescription = this.config.showDescription;
	},

	// Override socket notification handler.
	socketNotificationReceived (notification, payload) {
		if (notification === "NEWS_ITEMS") {
			const hadItems = this.newsItems.length > 0;
			this.generateFeed(payload);
			// The message can also be about feeds of other newsfeed modules, so keep the error until there is news
			if (this.newsItems.length > 0) this.error = null;

			if (!this.loaded) {
				if (this.config.hideLoading) {
					this.show();
				}
				this.scheduleUpdateInterval();
			} else if (!hadItems && this.newsItems.length > 0) {
				this.updateDom(this.config.animationSpeed);
			}

			this.loaded = true;
		} else if (notification === "NEWSFEED_ERROR") {
			// A failing feed must not hide the news of the other feeds
			if (this.newsItems.length > 0) return;

			this.error = this.translate(payload.error_type);
			this.scheduleUpdateInterval();
		} else if (notification === "ARTICLE_URL_STATUS") {
			if (this.config.showFullArticle) {
				this.articleFrameCheckPending = false;
				this.articleUnavailable = !payload.canFrame;
				if (!this.articleUnavailable) {
					// Article can be framed — now shift the bottom bar to allow scrolling
					document.getElementsByClassName("region bottom bar")[0].classList.add("newsfeed-fullarticle");
				}
				this.updateDom(100);
				if (this.articleUnavailable) {
					// Briefly show the unavailable message, then return to normal newsfeed view
					setTimeout(() => {
						this.resetDescrOrFullArticleAndTimer();
						this.updateDom(500);
					}, 3000);
				}
			}
		}
	},

	//Override getDom to handle the full article case with error handling
	getDom () {
		if (this.config.showFullArticle) {
			this.activeItemHash = this.newsItems[this.activeItem]?.hash;
			const wrapper = document.createElement("div");
			if (this.articleFrameCheckPending) {
				// Still waiting for the server-side framing check
				wrapper.innerHTML = `<div class="small dimmed">${this.translate("LOADING")}</div>`;
			} else if (this.articleUnavailable) {
				wrapper.innerHTML = `<div class="small dimmed">${this.translate("NEWSFEED_ARTICLE_UNAVAILABLE")}</div>`;
			} else {
				const container = document.createElement("div");
				container.className = "newsfeed-fullarticle-container";
				container.scrollTop = this.scrollPosition;
				const iframe = document.createElement("iframe");
				iframe.className = "newsfeed-fullarticle";
				// Always use the direct article URL — the CORS proxy is for server-side
				// RSS feed fetching, not for browser iframes.
				const item = this.newsItems[this.activeItem];
				iframe.src = item ? (typeof item.url === "string" ? item.url : item.url.href) : "";
				this.articleIframe = iframe;
				this.articleContainer = container;
				container.appendChild(iframe);
				wrapper.appendChild(container);
			}
			return Promise.resolve(wrapper);
		}
		return Module.prototype.getDom.call(this);
	},

	//Override fetching of template name
	getTemplate () {
		if (this.config.feedUrl) {
			return "oldconfig.njk";
		}
		return "newsfeed.njk";
	},

	//Override template data and return whats used for the current template
	getTemplateData () {
		if (this.activeItem >= this.newsItems.length) {
			this.activeItem = 0;
		}
		this.activeItemCount = this.newsItems.length;
		if (this.error) {
			this.activeItemHash = undefined;
			return {
				error: this.error
			};
		}
		if (this.newsItems.length === 0) {
			this.activeItemHash = undefined;
			return {
				empty: true
			};
		}

		const item = this.newsItems[this.activeItem];
		this.activeItemHash = item.hash;

		const items = this.newsItems.map((item) => {
			item.publishDate = moment(new Date(item.pubdate)).fromNow();
			return item;
		});

		return {
			loaded: true,
			config: this.config,
			isShowingDescription: this.isShowingDescription,
			sourceTitle: item.sourceTitle,
			publishDate: moment(new Date(item.pubdate)).fromNow(),
			title: item.title,
			url: this.getActiveItemURL(),
			description: item.description,
			items: items
		};
	},

	getActiveItemURL () {
		const item = this.newsItems[this.activeItem];
		if (item) {
			return typeof item.url === "string" ? item.url : item.url.href;
		} else {
			return "";
		}
	},

	getFeedById (feedId) {
		const [moduleIndex, feedIndex] = feedId.split(":").map(Number);
		if (moduleIndex !== this.data.index || !Number.isInteger(feedIndex) || feedIndex < 0) return;
		return this.config.feeds[feedIndex];
	},

	/**
	 * Gets a feed property by name
	 * @param {object} feed A feed object.
	 * @param {string} property The name of the property.
	 * @returns {string} The value of the specified property for the feed.
	 */
	getFeedProperty (feed, property) {
		let res = this.config[property];
		const f = this.getFeedById(feed);
		if (f && Object.hasOwn(f, property) && f[property] != null) res = f[property];
		return res;
	},

	/**
	 * Generate an ordered list of items for this configured module.
	 * @param {object} feeds An object with feeds returned by the node helper.
	 */
	generateFeed (feeds) {
		let newsItems = [];
		for (const feed in feeds) {
			const feedItems = feeds[feed];
			if (this.subscribedToFeed(feed)) {
				for (const item of feedItems) {
					item.sourceTitle = this.titleForFeed(feed);
					if (!(this.getFeedProperty(feed, "ignoreOldItems") && Date.now() - new Date(item.pubdate) > this.getFeedProperty(feed, "ignoreOlderThan"))) {
						newsItems.push(item);
					}
				}
			}
		}
		newsItems.sort((a, b) => {
			const dateA = new Date(a.pubdate);
			const dateB = new Date(b.pubdate);
			return dateB - dateA;
		});

		if (this.config.prohibitedWords.length > 0) {
			newsItems = newsItems.filter((item) => {
				for (const word of this.config.prohibitedWords) {
					if (item.title.toLowerCase().indexOf(word.toLowerCase()) > -1) {
						return false;
					}
				}
				return true;
			}, this);
		}

		// Limit after filtering, so prohibited items do not use up the limit
		if (this.config.maxNewsItems > 0) {
			newsItems = newsItems.slice(0, this.config.maxNewsItems);
		}

		newsItems.forEach((item) => {
			//Remove selected tags from the beginning of rss feed items (title or description)
			if (this.config.removeStartTags === "title" || this.config.removeStartTags === "both") {
				for (const startTag of this.config.startTags) {
					if (item.title.slice(0, startTag.length) === startTag) {
						item.title = item.title.slice(startTag.length, item.title.length);
					}
				}
			}

			if (this.config.removeStartTags === "description" || this.config.removeStartTags === "both") {
				if (this.isShowingDescription) {
					for (const startTag of this.config.startTags) {
						if (item.description.slice(0, startTag.length) === startTag) {
							item.description = item.description.slice(startTag.length, item.description.length);
						}
					}
				}
			}

			//Remove selected tags from the end of rss feed items (title or description)
			if (this.config.removeEndTags) {
				if (this.config.removeEndTags !== "description") {
					for (const endTag of this.config.endTags) {
						if (item.title.slice(-endTag.length) === endTag) {
							item.title = item.title.slice(0, -endTag.length);
						}
					}
				}

				if (this.config.removeEndTags !== "title" && this.isShowingDescription) {
					for (const endTag of this.config.endTags) {
						if (item.description.slice(-endTag.length) === endTag) {
							item.description = item.description.slice(0, -endTag.length);
						}
					}
				}
			}
		});

		// get updated news items and broadcast them
		// Compare by hash: every socket message contains new objects, even for unchanged items
		const previousHashes = new Set(this.newsItems.map((item) => item.hash));
		const updatedItems = [];
		newsItems.forEach((value) => {
			if (!previousHashes.has(value.hash)) {
				// Add item to updated items list
				updatedItems.push(value);
			}
		});

		// check if updated items exist, if so and if we should broadcast these updates, then lets do so
		if (this.config.broadcastNewsUpdates && updatedItems.length > 0) {
			this.sendNotification("NEWS_FEED_UPDATE", { items: updatedItems });
		}

		this.newsItems = newsItems;
	},

	/**
	 * Check if this module is configured to show this feed.
	 * @param {string} feedId Identifier of the feed to check.
	 * @returns {boolean} True if it is subscribed, false otherwise
	 */
	subscribedToFeed (feedId) {
		return Boolean(this.getFeedById(feedId));
	},

	/**
	 * Returns title for the specific feed url.
	 * @param {string} feedId Identifier of the feed
	 * @returns {string} The title of the feed
	 */
	titleForFeed (feedId) {
		return this.getFeedById(feedId)?.title || "";
	},

	/**
	 * Schedule visual update.
	 */
	scheduleUpdateInterval () {
		this.updateDom(this.config.animationSpeed);

		// Broadcast NewsFeed if needed
		if (this.config.broadcastNewsFeeds) {
			this.sendNotification("NEWS_FEED", { items: this.newsItems });
		}

		// #2638 Clear timer if it already exists
		if (this.timer) clearInterval(this.timer);

		this.timer = setInterval(() => {

			/*
			 * When animations are enabled, don't update the DOM unless we are actually changing what we are displaying.
			 * (Animating from a headline to itself is unsightly.)
			 * Cases:
			 *
			 * Number of items | Number of items | Display
			 * at last update  |   right now     | Behaviour
			 * ----------------------------------------------------
			 *     0           |      0          | do not update
			 *     0           |     >0          | update
			 *     1           |   0 or >1       | update
			 *     1           |      1          | update only if item details (hash value) changed
			 *    >1           |    any          | update
			 *
			 * (N.B. We set activeItemCount and activeItemHash in getTemplateData().)
			 */
			if (this.newsItems.length > 1 || this.newsItems.length !== this.activeItemCount || this.activeItemHash !== this.newsItems[0]?.hash) {
				this.activeItem++; // this is OK if newsItems.Length==1; getTemplateData will wrap it around
				this.updateDom(this.config.animationSpeed);
			}

			// Broadcast NewsFeed if needed
			if (this.config.broadcastNewsFeeds) {
				this.sendNotification("NEWS_FEED", { items: this.newsItems });
			}
		}, this.config.updateInterval);
	},

	resetDescrOrFullArticleAndTimer () {
		this.isShowingDescription = this.config.showDescription;
		this.config.showFullArticle = false;
		this.scrollPosition = 0;
		this.articleIframe = null;
		this.articleContainer = null;
		this.articleFrameCheckPending = false;
		this.articleUnavailable = false;
		// reset bottom bar alignment
		document.getElementsByClassName("region bottom bar")[0].classList.remove("newsfeed-fullarticle");
		if (!this.timer) {
			this.scheduleUpdateInterval();
		}
	},

	notificationReceived (notification) {
		const before = this.activeItem;
		if (notification === "MODULE_DOM_CREATED" && this.config.hideLoading) {
			this.hide();
		} else if (notification === "ARTICLE_NEXT") {
			this.activeItem++;
			if (this.activeItem >= this.newsItems.length) {
				this.activeItem = 0;
			}
			this.resetDescrOrFullArticleAndTimer();
			Log.debug(`[newsfeed] going from article #${before} to #${this.activeItem} (of ${this.newsItems.length})`);
			this.updateDom(100);
		} else if (notification === "ARTICLE_PREVIOUS") {
			this.activeItem--;
			if (this.activeItem < 0) {
				this.activeItem = Math.max(0, this.newsItems.length - 1);
			}
			this.resetDescrOrFullArticleAndTimer();
			Log.debug(`[newsfeed] going from article #${before} to #${this.activeItem} (of ${this.newsItems.length})`);
			this.updateDom(100);
		}
		else if (notification === "ARTICLE_MORE_DETAILS") {
			if (this.config.showFullArticle === true) {
				// iframe already showing — scroll down
				this.scrollPosition += this.config.scrollLength;
				if (this.articleContainer) this.articleContainer.scrollTop = this.scrollPosition;
				Log.debug(`[newsfeed] scrolling down, offset: ${this.scrollPosition}`);
			} else if (this.isShowingDescription) {
				// description visible — step up to full article
				this.showFullArticle();
			} else {
				// only title visible — show description first
				this.isShowingDescription = true;
				Log.debug("[newsfeed] showing article description");
				this.updateDom(100);
			}
		} else if (notification === "ARTICLE_SCROLL_UP") {
			if (this.config.showFullArticle === true) {
				this.scrollPosition = Math.max(0, this.scrollPosition - this.config.scrollLength);
				if (this.articleContainer) this.articleContainer.scrollTop = this.scrollPosition;
				Log.debug(`[newsfeed] scrolling up, offset: ${this.scrollPosition}`);
			}
		} else if (notification === "ARTICLE_LESS_DETAILS") {
			this.resetDescrOrFullArticleAndTimer();
			Log.debug("[newsfeed] showing only article titles again");
			this.updateDom(100);
		} else if (notification === "ARTICLE_TOGGLE_FULL") {
			if (this.config.showFullArticle) {
				this.activeItem++;
				this.resetDescrOrFullArticleAndTimer();
			} else {
				this.showFullArticle();
			}
		} else if (notification === "ARTICLE_INFO_REQUEST") {
			const infoItem = this.newsItems[this.activeItem];
			if (infoItem) {
				this.sendNotification("ARTICLE_INFO_RESPONSE", {
					title: infoItem.title,
					source: infoItem.sourceTitle,
					date: infoItem.pubdate,
					desc: infoItem.description,
					url: typeof infoItem.url === "string" ? infoItem.url : infoItem.url.href
				});
			}
		}
	},

	showFullArticle () {
		const item = this.newsItems[this.activeItem];
		const hasUrl = item && item.url && (typeof item.url === "string" ? item.url : item.url.href);
		if (!hasUrl) {
			Log.debug("[newsfeed] no article URL available, skipping full article view");
			return;
		}
		this.isShowingDescription = false;
		this.config.showFullArticle = true;
		// Check server-side whether the article URL allows framing.
		// The bottom bar CSS class is only added once we know the iframe will be shown.
		this.articleFrameCheckPending = true;
		this.articleUnavailable = false;
		const rawUrl = typeof item.url === "string" ? item.url : item.url.href;
		this.sendSocketNotification("CHECK_ARTICLE_URL", rawUrl);
		clearInterval(this.timer);
		this.timer = null;
		Log.debug("[newsfeed] showing full article");
		this.updateDom(100);
	}
});
