import { createRequire } from "node:module";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";
import { chromium } from "playwright";

const require = createRequire(import.meta.url);

// global absolute root path
global.root_path = path.resolve(`${import.meta.dirname}/../../../`);

const indexFile = `${global.root_path}/index.html`;
const cssFile = `${global.root_path}/config/custom.css`;
const sampleCss = [
	".region.row3 {",
	" top: 0;",
	"}",
	".region.row3.left {",
	" top: 100%;",
	"}"
];
let indexData = "";
let cssData = "";

let browser;
let context;
let page;

/**
 * Ensure Playwright browser and context are available.
 * @returns {Promise<void>}
 */
const ensureContext = async () => {
	if (!browser) {
		// Additional args for CI stability to prevent crashes
		const launchOptions = {
			headless: true,
			args: [
				"--disable-dev-shm-usage", // Overcome limited resource problems in Docker/CI
				"--disable-gpu", // Disable GPU hardware acceleration
				"--no-sandbox", // Required for running as root in some CI environments
				"--disable-setuid-sandbox",
				"--single-process" // Run in single process mode for better stability in CI
			]
		};
		browser = await chromium.launch(launchOptions);
	}
	if (!context) {
		context = await browser.newContext();
	}
};

/**
 * Open a fresh page pointing to the provided url.
 * @param {string} url target url
 * @returns {Promise<import('playwright').Page>} initialized page instance
 */
const openPage = async (url) => {
	await ensureContext();
	if (page) {
		await page.close();
	}
	page = await context.newPage();
	await page.goto(url, { waitUntil: "load" });
	return page;
};

/**
 * Close page, context and browser if they exist.
 * @returns {Promise<void>}
 */
const closeBrowser = async () => {
	if (page) {
		await page.close();
		page = null;
	}
	if (context) {
		await context.close();
		context = null;
	}
	if (browser) {
		await browser.close();
		browser = null;
	}
};

export const getPage = () => {
	if (!page) {
		throw new Error("Playwright page is not initialized. Call getDocument() first.");
	}
	return page;
};

export const startApplication = async (configFilename) => {
	vi.resetModules();

	// Clear CommonJS config caches; the ESM app is reused across starts.
	Object.keys(require.cache).forEach((key) => {
		if (
			key.includes("/tests/configs/")
			|| key.includes("/config/config")
		) {
			delete require.cache[key];
		}
	});

	if (global.app) {
		await stopApplication();
	}

	// Use MM_PORT if preset by a test, otherwise default to 8080.
	const port = Number(process.env.MM_PORT) || 8080;
	global.testPort = port;

	// Set config sample for use in test
	let configPath;
	if (configFilename === "") {
		configPath = "config/config.js";
	} else {
		configPath = configFilename;
	}

	process.env.MM_CONFIG_FILE = configPath;

	// Ensure MM_PORT is set before app loads
	process.env.MM_PORT = port.toString();

	process.env.mmTestMode = "true";
	process.setMaxListeners(0);
	global.app = (await import(`${global.root_path}/js/app.mjs`)).default;

	return global.app.start();
};

export const stopApplication = async (waitTime = 100) => {
	await closeBrowser();

	if (!global.app) {
		delete global.testPort;
		return Promise.resolve();
	}

	await global.app.stop();
	delete global.app;
	delete global.testPort;
	delete process.env.MM_PORT;

	// Wait for any pending async operations to complete before closing DOM
	await new Promise((resolve) => setTimeout(resolve, waitTime));
};

export const getDocument = async () => {
	const port = global.testPort || global.config.port || 8080;
	const address = global.config.address === "0.0.0.0" ? "localhost" : global.config.address || "localhost";
	const url = `http://${address}:${port}`;

	await openPage(url);
};

export const fixupIndex = async () => {
	// read and save the git level index file
	indexData = (await fs.promises.readFile(indexFile)).toString();
	// make lines of the content
	const workIndexLines = indexData.split(os.EOL);
	// loop thru the lines to find place to insert new region
	for (const l in workIndexLines) {
		if (workIndexLines[l].includes("region top right")) {
			// insert a new line with new region definition
			workIndexLines.splice(l, 0, "      <div class=\"region row3 left\"><div class=\"container\"></div></div>");
			break;
		}
	}
	// write out the new index.html file, not append
	await fs.promises.writeFile(indexFile, workIndexLines.join(os.EOL), { flush: true });
	// read in the current custom.css
	cssData = (await fs.promises.readFile(cssFile)).toString();
	// write out the custom.css for this testcase, matching the new region name
	await fs.promises.writeFile(cssFile, sampleCss.join(os.EOL), { flush: true });
};

export const restoreIndex = async () => {
	// if we read in data
	if (indexData.length > 0) {
		//write out saved index.html
		await fs.promises.writeFile(indexFile, indexData, { flush: true });
		// write out saved custom.css
		await fs.promises.writeFile(cssFile, cssData, { flush: true });
	}
};
