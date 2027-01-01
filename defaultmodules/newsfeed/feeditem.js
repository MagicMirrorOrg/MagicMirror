import crypto from "node:crypto";
import { htmlToText } from "html-to-text";
import Log from "logger";

// html-to-text formatter that re-emits an allowed inline tag around its content,
// so feeds that send real <em>/<strong> elements keep their emphasis. `br` is a void
// element, so it is emitted as a single self-contained tag with no children/closing tag.
const keepTagFormatter = (elem, walk, builder, formatOptions) => {
	const { tagName } = formatOptions;
	if (tagName === "br") {
		builder.addLiteral("<br>");
		return;
	}
	builder.addLiteral(`<${tagName}>`);
	walk(elem.children, builder);
	builder.addLiteral(`</${tagName}>`);
};

// html-to-text converts headings to capital letters by default.
const headingSelectors = ["h1", "h2", "h3", "h4", "h5", "h6"].map((selector) => ({ selector, options: { uppercase: false } }));

/**
 * Sanitizes a feed string, keeping only the given allowlist of basic
 * formatting tags and neutralizing everything else.
 *
 * The approach is allowlist-only and therefore safe to render unescaped:
 * html-to-text first strips all real markup (scripts, links, images, …) and
 * decodes entities to text, then EVERYTHING is HTML-escaped and ONLY the exact,
 * attribute-free allowlisted tags are restored. No attributes, event handlers,
 * or other tags can survive, so arbitrary HTML/script injection is impossible.
 * @param {string} html - The raw title or description from the feed.
 * @param {string[]} [allowedTags] - Tags to keep, already validated by the caller.
 * @returns {string} Safe HTML containing at most the allowed formatting tags.
 */
const sanitizeBasicHtml = (html, allowedTags = []) => {
	// `br` keeps its default "collapse to a space" behavior unless explicitly allowed.
	const keepTagSelectors = allowedTags.map((tagName) => ({ selector: tagName, format: "keepTag", options: { tagName } }));

	const text = htmlToText(html, {
		wordwrap: false,
		formatters: { keepTag: keepTagFormatter },
		selectors: [
			{ selector: "a", options: { ignoreHref: true, noAnchorUrl: true } },
			{ selector: "br", format: "inlineSurround", options: { prefix: " " } },
			{ selector: "img", format: "skip" },
			...headingSelectors,
			...keepTagSelectors
		]
	});

	const escaped = text
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;");

	if (allowedTags.length === 0) {
		return escaped;
	}

	// Restore only the exact, attribute-free allowed opening/closing tags after escaping.
	const restoreAllowedTags = new RegExp(`&lt;(/?(?:${allowedTags.join("|")}))&gt;`, "g");
	return escaped.replace(restoreAllowedTags, "<$1>");
};

/**
 * Checks whether a value is a usable Date object.
 * @param {unknown} value - The value to check.
 * @returns {boolean} True for a Date with a valid time.
 */
const isValidDate = (value) => value instanceof Date && !Number.isNaN(value.getTime());

/**
 * Parses a raw feed date string. `new Date()` rejects CET/CEST, so they are replaced
 * with their fixed offsets. Other abbreviations (BST, IST, ...) are ambiguous and not guessed.
 * @param {string} [text] - The raw date text from the feed.
 * @returns {Date} The parsed date, invalid if the text cannot be parsed.
 */
const parseRawDate = (text = "") => new Date(text.trim().replace(/\s+CEST$/i, " +0200").replace(/\s+CET$/i, " +0100"));

// feedparser returns null for dates it cannot parse, so fall back to the raw feed text (see danmactough/node-feedparser#309).
const RAW_DATE_FIELDS = ["rss:pubdate", "atom:published", "dc:date", "atom:updated"];

/**
 * Returns the publication date of a feed item, preferring the dates parsed by feedparser.
 * @param {object} item - The parsed feed item from feedparser.
 * @returns {string|null} The date as ISO string, or null when no valid date is found.
 */
const getPubdate = (item) => {
	const parsedDate = [item.pubdate, item.date].find(isValidDate);
	if (parsedDate) {
		return parsedDate.toISOString();
	}

	for (const field of RAW_DATE_FIELDS) {
		const rawDate = parseRawDate(item[field]?.["#"]);
		if (isValidDate(rawDate)) {
			return rawDate.toISOString();
		}
	}

	return null;
};

/**
 * Converts a raw feedparser item into the MagicMirror newsfeed item contract.
 * @param {object} item - The parsed feed item from feedparser.
 * @param {object} [options] - Normalization options.
 * @param {string[]} [options.allowedBasicHtmlTags] - Inline tags allowed to survive sanitization.
 * @param {boolean} [options.logFeedWarnings] - Whether to log a warning for items missing a title or publication date.
 * @returns {{title:string, description:string, pubdate:string, url:string, hash:string}|null} The normalized item, or null when title or a valid pubdate is missing.
 */
const normalizeFeedItem = (item, { allowedBasicHtmlTags = [], logFeedWarnings = false } = {}) => {
	// feedparser strips HTML from item.title; recover the raw title so inline
	// formatting tags (e.g. <em>) in titles survive sanitizeBasicHtml below.
	const title = (item["rss:title"] && item["rss:title"]["#"]) || (item["atom:title"] && item["atom:title"]["#"]) || item.title;
	// feedparser returns null (not "") for a missing/empty description or summary.
	let description = item.description || item.summary || "";
	const pubdate = getPubdate(item);
	const url = item.link || item.guid || "";

	if (!title || !pubdate) {
		if (logFeedWarnings) {
			Log.warn("Can't parse feed item:", item);
			Log.warn(`Title: ${title}`);
			Log.warn(`Description: ${description}`);
			Log.warn(`Pubdate: ${pubdate}`);
		}
		return null;
	}

	let displayTitle;
	if (allowedBasicHtmlTags.length > 0) {
		// Keep the configured basic formatting tags in both fields, strip everything else
		description = sanitizeBasicHtml(description, allowedBasicHtmlTags);
		displayTitle = sanitizeBasicHtml(title, allowedBasicHtmlTags);
	} else {
		// Let the template escape plain text exactly once.
		const textOptions = {
			wordwrap: false,
			selectors: [
				{ selector: "a", options: { ignoreHref: true, noAnchorUrl: true } },
				{ selector: "br", format: "inlineSurround", options: { prefix: " " } },
				{ selector: "img", format: "skip" },
				...headingSelectors
			]
		};
		description = htmlToText(description, textOptions);
		displayTitle = htmlToText(title, textOptions);
	}

	return {
		title: displayTitle,
		description,
		pubdate,
		url,
		// Hash on the original title so the dedup identity is stable regardless of allowedBasicHtmlTags
		hash: crypto.createHash("sha256").update(`${pubdate} :: ${title} :: ${url}`).digest("hex")
	};
};

export {
	sanitizeBasicHtml,
	normalizeFeedItem
};
