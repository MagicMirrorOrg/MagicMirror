describe("loadFileForModule", () => {
	let appendedFiles;
	let loadFileForModule;

	beforeEach(async () => {
		vi.resetModules();
		appendedFiles = [];
		const appendChild = (element) => {
			appendedFiles.push(element.href ?? element.src);
			element.onload();
		};
		vi.stubGlobal("document", {
			createElement: () => ({}),
			getElementsByTagName: () => [{ appendChild }]
		});
		vi.stubGlobal("Log", { log: vi.fn(), error: vi.fn() });

		({ loadFileForModule } = await import("../../../js/loader.js"));
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	const createModule = (name) => ({ file: (file) => `modules/${name}/${file}` });

	it("should load files with the same name for each module", async () => {
		await loadFileForModule("styles.css", createModule("first"));
		await loadFileForModule("styles.css", createModule("second"));

		expect(appendedFiles).toEqual(["modules/first/styles.css", "modules/second/styles.css"]);
	});

	it("should load a file only once for several instances of a module", async () => {
		await loadFileForModule("styles.css", createModule("first"));
		await loadFileForModule("styles.css", createModule("first"));

		expect(appendedFiles).toEqual(["modules/first/styles.css"]);
	});

	it("should load vendor files and files with a path only once", async () => {
		for (const name of ["first", "second"]) {
			await loadFileForModule("moment.js", createModule(name));
			await loadFileForModule("https://example.com/lib.js", createModule(name));
		}

		expect(appendedFiles).toEqual([globalThis.vendor["moment.js"], "https://example.com/lib.js"]);
	});
});
