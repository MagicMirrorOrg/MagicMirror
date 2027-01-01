import { normalizeFeedItem, sanitizeBasicHtml } from "../../../../../defaultmodules/newsfeed/feeditem.js";

// The full safe list users may opt into; most tests run with it enabled.
const ALL_TAGS = ["b", "strong", "i", "em", "u", "br", "code", "s", "sub", "sup"];
const sanitize = (html, allowedTags = ALL_TAGS) => sanitizeBasicHtml(html, allowedTags);
const feedItem = (dateFields) => ({ title: "Article", link: "https://example.com/article", ...dateFields });

describe("feeditem.sanitizeBasicHtml", () => {
	it("keeps real basic formatting tags", () => {
		expect(sanitize("<b>a</b> <strong>b</strong> <i>c</i> <em>d</em> <u>e</u>"))
			.toBe("<b>a</b> <strong>b</strong> <i>c</i> <em>d</em> <u>e</u>");
	});

	it("keeps the additional safe tags (code, s, sub, sup)", () => {
		expect(sanitize("<code>x</code> <s>y</s> <sub>z</sub> <sup>w</sup>"))
			.toBe("<code>x</code> <s>y</s> <sub>z</sub> <sup>w</sup>");
	});

	it("renders entity-encoded formatting tags (e.g. The Atlantic feed)", () => {
		// Feeds like theatlantic.com ship emphasis as escaped entities
		expect(sanitize("the &lt;em&gt;Atlantic&lt;/em&gt; ocean")).toBe("the <em>Atlantic</em> ocean");
	});

	it("handles emphasis inside titles regardless of how the parser delivers it", () => {
		// The Atlantic uses <em> in titles, e.g. "That's Enough, <em>Euphoria</em>"
		const expected = "That’s Enough, <em>Euphoria</em>";
		expect(sanitize("That’s Enough, <em>Euphoria</em>")).toBe(expected);
		expect(sanitize("That’s Enough, &lt;em&gt;Euphoria&lt;/em&gt;")).toBe(expected);
	});

	it("strips attributes from allowed tags", () => {
		const result = sanitize("<b onclick=\"steal()\" class=\"x\">bold</b>");
		expect(result).toBe("<b>bold</b>");
		expect(result).not.toContain("onclick");
		expect(result).not.toContain("class");
	});

	it("neutralizes script tags", () => {
		expect(sanitize("<script>alert(1)</script>hello")).not.toContain("<script");
		// Entity-encoded scripts must stay inert text, never become live markup
		const encoded = sanitize("&lt;script&gt;alert(1)&lt;/script&gt;");
		expect(encoded).not.toContain("<script");
		expect(encoded).toContain("&lt;script&gt;");
	});

	it("drops images and link hrefs but keeps disallowed-tag text", () => {
		const result = sanitize("<img src=\"x\" onerror=\"alert(1)\"><a href=\"https://evil.example\">link</a><h1>title</h1>");
		expect(result).not.toContain("onerror");
		expect(result).not.toContain("href");
		expect(result).not.toContain("<h1>");
		expect(result).toContain("link");
		expect(result.toLowerCase()).toContain("title");
	});

	it("keeps the case of headings", () => {
		expect(sanitize("<p>Intro</p><h2>What is suspend to RAM?</h2><p>Text</p>", ["em"])).toContain("What is suspend to RAM?");
	});

	it("escapes bare HTML special characters in plain text", () => {
		expect(sanitize("Fish &amp; Chips for &lt; 5")).toBe("Fish &amp; Chips for &lt; 5");
	});

	it("only keeps tags present in the supplied allowlist", () => {
		// Allow just <em>: a safe-but-not-allowed <strong> must become plain text.
		const result = sanitize("<em>kept</em> <strong>dropped</strong>", ["em"]);
		expect(result).toBe("<em>kept</em> dropped");
		expect(result).not.toContain("<strong>");
	});

	it("escapes everything when the allowlist is empty", () => {
		expect(sanitize("<em>hi</em> &amp; <b>bye</b>", [])).toBe("hi &amp; bye");
	});

	it("renders <br> as a single self-closing tag when allowed", () => {
		const result = sanitize("a<br>b", ["br"]);
		expect(result).toContain("<br>");
		expect(result).not.toContain("<br></br>");
		expect(result).not.toContain("&lt;br&gt;");
	});

	it("collapses <br> to a space when not allowed", () => {
		const result = sanitize("a<br>b", ["em"]);
		expect(result).not.toContain("<br>");
		expect(result).toBe("a b");
	});
});

describe("feeditem.normalizeFeedItem", () => {
	const cet = { "#": "Wed, 09 Dec 2026 15:11:16 CET" };
	const parsed = new Date("2026-12-09T10:00:00Z");
	const invalid = new Date("invalid");

	it.each([
		["pubdate", { pubdate: parsed }, "2026-12-09T10:00:00.000Z"],
		["date if pubdate is invalid", { pubdate: invalid, date: parsed }, "2026-12-09T10:00:00.000Z"],
		["parsed date over raw CET", { pubdate: parsed, "rss:pubdate": cet }, "2026-12-09T10:00:00.000Z"],
		["raw CET", { "rss:pubdate": cet }, "2026-12-09T14:11:16.000Z"],
		["raw CEST", { "rss:pubdate": { "#": "Wed, 09 Jun 2027 15:11:16 CEST" } }, "2027-06-09T13:11:16.000Z"],
		["raw Atom CET", { "atom:published": cet }, "2026-12-09T14:11:16.000Z"],
		["raw Dublin Core CET", { "dc:date": cet }, "2026-12-09T14:11:16.000Z"],
		["raw Atom updated CET", { "atom:updated": cet }, "2026-12-09T14:11:16.000Z"],
		["raw CET with trailing whitespace", { "rss:pubdate": { "#": "Wed, 09 Dec 2026 15:11:16 CET " } }, "2026-12-09T14:11:16.000Z"],
		["raw CEST with trailing whitespace", { "rss:pubdate": { "#": "Wed, 09 Jun 2027 15:11:16 CEST " } }, "2027-06-09T13:11:16.000Z"],
		["no date", {}, null],
		["only invalid dates", { pubdate: invalid, date: invalid }, null],
		["an unknown zone", { "rss:pubdate": { "#": "Wed, 09 Dec 2026 15:11:16 BST" } }, null]
	])("uses %s", (_name, dateFields, expected) => {
		expect(normalizeFeedItem(feedItem(dateFields))?.pubdate ?? null).toBe(expected);
	});

	it.each(["h1", "h2", "h3", "h4", "h5", "h6"])("keeps the case of a %s heading in the description", (tag) => {
		const description = `<p>Intro</p><${tag}>What is suspend to RAM?</${tag}><p>Text</p>`;
		const item = normalizeFeedItem(feedItem({ pubdate: parsed, description }));
		expect(item.description).toContain("What is suspend to RAM?");
	});
});
