import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import NewsfeedFetcher from "../../../../../defaultmodules/newsfeed/newsfeedfetcher.js";

const xmlContent = fs.readFileSync(path.resolve(import.meta.dirname, "../../../../mocks/newsfeed_test.xml"), "utf8");

const feedResponse = (fetcher, xml = xmlContent) => new Promise((resolve) => {
	fetcher.onReceive(() => resolve(fetcher.items));
	fetcher.httpFetcher.emit("response", { body: Readable.from([xml]) });
});

// Response body that delivers `head`, then waits until the test resumes or breaks the download.
const pausedBody = (head) => {
	const paused = Promise.withResolvers();
	const rest = Promise.withResolvers();
	const body = Readable.from((async function *() {
		yield head;
		paused.resolve();
		yield await rest.promise;
	})());
	// setImmediate lets the delivered chunk get through the parser first.
	const reached = paused.promise.then(() => new Promise((resolve) => setImmediate(resolve)));
	return { body, reached, resume: rest.resolve, fail: rest.reject };
};

describe("NewsfeedFetcher", () => {
	it("parses all items from the test fixture", async () => {
		const fetcher = new NewsfeedFetcher("http://test.example/feed", 60000, "UTF-8", false);
		const items = await feedResponse(fetcher);

		expect(items).toHaveLength(10);
	});

	it("parses title, URL, publication date and description", async () => {
		const fetcher = new NewsfeedFetcher("http://test.example/feed", 60000, "UTF-8", false);
		const items = await feedResponse(fetcher);
		const item = items[0];

		expect(item.title).toBe("QPanel 0.13.0");
		expect(item.url).toBe("https://rodrigoramirez.com/qpanel-0-13-0/");
		expect(item.pubdate).toBe("2016-09-20T11:16:08.000Z");
		expect(item.description).toBeTruthy();
	});

	it("strips HTML tags from descriptions", async () => {
		const fetcher = new NewsfeedFetcher("http://test.example/feed", 60000, "UTF-8", false);
		const items = await feedResponse(fetcher);

		for (const item of items) {
			expect(item.description).not.toMatch(/<[^>]+>/);
		}
	});

	it("defaults to an empty description when an Atom entry has no summary content", async () => {
		const fetcher = new NewsfeedFetcher("http://test.example/feed", 60000, "UTF-8", false);
		const feed = `
			<feed xmlns="http://www.w3.org/2005/Atom">
				<entry>
					<title>No summary</title>
					<summary type="text"></summary>
					<updated>2026-09-14T12:00:00Z</updated>
				</entry>
			</feed>`;
		const items = await feedResponse(fetcher, feed);

		expect(items).toHaveLength(1);
		expect(items[0].description).toBe("");
	});

	it("generates a stable SHA-256 hash for each item", async () => {
		const fetcher = new NewsfeedFetcher("http://test.example/feed", 60000, "UTF-8", false);
		const items = await feedResponse(fetcher);

		for (const item of items) {
			expect(item.hash).toMatch(/^[a-f0-9]{64}$/);
		}
	});

	it("discards items without a title", async () => {
		const xml = xmlContent.replace("<title>QPanel 0.13.0</title>", "<title></title>");
		const fetcher = new NewsfeedFetcher("http://test.example/feed", 60000, "UTF-8", false);
		const items = await feedResponse(fetcher, xml);

		expect(items).toHaveLength(9);
	});

	it("discards items without a publication date", async () => {
		const xml = xmlContent.replace("<pubDate>Tue, 20 Sep 2016 11:16:08 +0000</pubDate>", "<pubDate></pubDate>");
		const fetcher = new NewsfeedFetcher("http://test.example/feed", 60000, "UTF-8", false);
		const items = await feedResponse(fetcher, xml);

		expect(items).toHaveLength(9);
	});

	it("parses CET dates and skips unparsable ones without dropping the rest", async () => {
		const xml = `
			<rss version="2.0">
				<channel>
					<title>Dates</title>
					<item>
						<title>CET</title>
						<pubDate>Wed, 09 Dec 2026 15:11:16 CET</pubDate>
					</item>
					<item>
						<title>Unparsable</title>
						<pubDate>1862-06-01T12:00:00-04:56:02</pubDate>
					</item>
					<item>
						<title>Standard</title>
						<pubDate>Wed, 09 Dec 2026 14:11:16 +0000</pubDate>
					</item>
				</channel>
			</rss>`;
		const fetcher = new NewsfeedFetcher("http://test.example/feed", 60000, "UTF-8", false);
		const items = await feedResponse(fetcher, xml);

		expect(items.map((item) => item.title)).toEqual(["CET", "Standard"]);
		expect(items.map((item) => item.pubdate)).toEqual(["2026-12-09T14:11:16.000Z", "2026-12-09T14:11:16.000Z"]);
	});

	it("calls onError when feed XML is malformed", async () => {
		const fetcher = new NewsfeedFetcher("http://test.example/feed", 60000, "UTF-8", false);
		const error = new Promise((resolve) => fetcher.onError((_fetcher, info) => resolve(info)));
		fetcher.httpFetcher.emit("response", { body: Readable.from(["this is not xml at all <<<"]) });

		await expect(error).resolves.toMatchObject({ errorType: "PARSE_ERROR" });
	});

	it("calls onError when an HTTP error is emitted", async () => {
		const fetcher = new NewsfeedFetcher("http://test.example/feed", 60000, "UTF-8", false);
		const error = new Promise((resolve) => fetcher.onError((_fetcher, info) => resolve(info)));
		fetcher.httpFetcher.emit("error", { message: "404", translationKey: "MODULE_ERROR_CLIENT_ERROR" });

		expect(await error).toMatchObject({ message: "404", translationKey: "MODULE_ERROR_CLIENT_ERROR" });
	});

	it("increases reloadInterval when feed TTL is larger", async () => {
		const ttlMinutes = 30;
		const xml = xmlContent.replace("    <item>", `    <ttl>${ttlMinutes}</ttl>\n    <item>`);
		const fetcher = new NewsfeedFetcher("http://test.example/feed", 60000, "UTF-8", false);
		await feedResponse(fetcher, xml);

		expect(fetcher.httpFetcher.reloadInterval).toBe(ttlMinutes * 60 * 1000);
	});

	it("does not decrease reloadInterval when feed TTL is smaller", async () => {
		const xml = xmlContent.replace("    <item>", "    <ttl>1</ttl>\n    <item>");
		const fetcher = new NewsfeedFetcher("http://test.example/feed", 600000, "UTF-8", false);
		await feedResponse(fetcher, xml);

		expect(fetcher.httpFetcher.reloadInterval).toBe(600000);
	});

	it("caps TTL at 24 hours", async () => {
		const xml = xmlContent.replace("    <item>", "    <ttl>2880</ttl>\n    <item>");
		const fetcher = new NewsfeedFetcher("http://test.example/feed", 60000, "UTF-8", false);
		await feedResponse(fetcher, xml);

		expect(fetcher.httpFetcher.reloadInterval).toBe(24 * 60 * 60 * 1000);
	});

	it("updates reloadInterval only when the configured value is smaller", () => {
		const fetcher = new NewsfeedFetcher("http://test.example/feed", 60000, "UTF-8", false);

		fetcher.setReloadInterval(30000);
		expect(fetcher.httpFetcher.reloadInterval).toBe(30000);
		fetcher.setReloadInterval(120000);
		expect(fetcher.httpFetcher.reloadInterval).toBe(30000);
		fetcher.setReloadInterval(500);
		expect(fetcher.httpFetcher.reloadInterval).toBe(30000);
	});

	it("uses allowedBasicHtmlTags from the fifth constructor argument", async () => {
		const xml = xmlContent.replace("<title>QPanel 0.13.0</title>", "<title><![CDATA[<em>QPanel</em> 0.13.0]]></title>");
		const fetcher = new NewsfeedFetcher("http://test.example/feed", 60000, "UTF-8", false, ["em"]);
		const items = await feedResponse(fetcher, xml);

		expect(items[0].title).toBe("<em>QPanel</em> 0.13.0");
	});

	it("keeps article URLs direct and omits the removed proxy metadata", async () => {
		const fetcher = new NewsfeedFetcher("http://test.example/feed", 60000, "UTF-8", false);
		const items = await feedResponse(fetcher);

		expect(items).toHaveLength(10);
		for (const item of items) {
			expect(item.url).toMatch(/^https?:\/\//);
			expect(item.url).not.toContain("/cors?url=");
			expect(item).not.toHaveProperty("useCorsProxy");
		}
	});

	it("keeps the previous items while an update is still downloading", async () => {
		const fetcher = new NewsfeedFetcher("http://test.example/feed", 60000, "UTF-8", false);
		await feedResponse(fetcher);
		const xml = xmlContent.replace("<title>QPanel 0.13.0</title>", "<title>QPanel 0.14.0</title>");
		const split = xml.indexOf("</item>") + "</item>".length;
		const download = pausedBody(xml.slice(0, split));
		const received = new Promise((resolve) => fetcher.onReceive(() => resolve(fetcher.items)));

		fetcher.httpFetcher.emit("response", { body: download.body });
		await download.reached;
		const titlesDuringDownload = fetcher.items.map((item) => item.title);
		download.resume(xml.slice(split));
		const updatedItems = await received;

		expect(titlesDuringDownload).toHaveLength(10);
		expect(titlesDuringDownload[0]).toBe("QPanel 0.13.0");
		expect(updatedItems).toHaveLength(10);
		expect(updatedItems[0].title).toBe("QPanel 0.14.0");
	});

	it("keeps the previous items when the download breaks off", async () => {
		const fetcher = new NewsfeedFetcher("http://test.example/feed", 60000, "UTF-8", false);
		const previousItems = [...await feedResponse(fetcher)];
		const download = pausedBody(xmlContent.slice(0, xmlContent.indexOf("</item>") + "</item>".length));
		const error = new Promise((resolve) => fetcher.onError((_fetcher, info) => resolve(info)));

		fetcher.httpFetcher.emit("response", { body: download.body });
		await download.reached;
		download.fail(new Error("connection reset"));

		await expect(error).resolves.toMatchObject({ errorType: "PARSE_ERROR" });
		expect(fetcher.items).toEqual(previousItems);
	});
});
