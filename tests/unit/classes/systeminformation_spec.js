const { execFileSync } = require("node:child_process");

describe("SystemInformation", () => {
	it("should output system information", () => {
		const output = execFileSync(process.execPath, ["./js/systeminformation.mjs"], {
			encoding: "utf8",
			env: { ...process.env, mmTestMode: "false" },
			timeout: 15000
		});

		expect(output).toContain("platform: linux");
	});
});
