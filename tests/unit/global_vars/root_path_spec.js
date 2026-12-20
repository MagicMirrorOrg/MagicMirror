import fs from "node:fs";
import path from "node:path";
import packageJson from "../../../package.json" with { type: "json" };

const root_path = path.join(import.meta.dirname, "../../..");
const version = packageJson.version;

describe("'global.root_path' set in js/app.mjs", () => {
	const expectedSubPaths = ["modules", "serveronly", "js", "js/app.mjs", "js/main.js", "js/electron.mjs", "config"];

	expectedSubPaths.forEach((subpath) => {
		it(`contains a file/folder "${subpath}"`, () => {
			expect(fs.existsSync(path.join(root_path, subpath))).toBe(true);
		});
	});

	it("should not modify global.root_path for testing", () => {
		expect(global.root_path).toBeUndefined();
	});

	it("should not modify global.version for testing", () => {
		expect(global.version).toBeUndefined();
	});

	it("should expect the global.version equals package.json file", () => {
		const versionPackage = JSON.parse(fs.readFileSync("package.json", "utf8")).version;
		expect(version).toBe(versionPackage);
	});
});
