import fs from "node:fs";
import path from "node:path";
import * as helpers from "./helpers/global-setup.mjs";

const collectCssPaths = (pattern, content, basePath = "") => {
	return [...content.matchAll(pattern)].map((match) => path.posix.join(basePath, match[1]));
};

describe("All font assets from roboto.css should be downloadable", () => {
	const wrapperContent = fs.readFileSync(`${global.root_path}/css/roboto.css`, "utf8");
	const stylesheets = collectCssPaths(/@import\s+["']([^"']+)["'];/g, wrapperContent, "css");
	const fontFiles = stylesheets.flatMap((stylesheet) => {
		const content = fs.readFileSync(path.join(global.root_path, stylesheet), "utf8");
		return collectCssPaths(/\burl\(['"]?([^'")]+)['"]?\)/g, content, path.posix.dirname(stylesheet));
	});
	const assets = [...stylesheets, ...fontFiles];

	beforeAll(async () => {
		await helpers.startApplication("tests/configs/without_modules.js");
	});

	afterAll(async () => {
		await helpers.stopApplication();
	});

	it.each(assets)("should return 200 HTTP code for file '/%s'", async (asset) => {
		const res = await fetch(`http://localhost:8080/${asset}`);
		expect(res.status).toBe(200);
	});
});
