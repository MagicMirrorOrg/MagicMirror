import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// MagicMirror aliases that js/alias-resolver.mjs provides at runtime.
const alias = [
	{
		find: "logger",
		replacement: fileURLToPath(new URL("./js/logger.mjs", import.meta.url))
	},
	{
		find: "node_helper",
		replacement: fileURLToPath(new URL("./js/node_helper.mjs", import.meta.url))
	}
];

/*
 * Sequential execution keeps our shared test server stable:
 * - All suites bind to port 8080
 * - Fixtures and temp paths are reused between tests
 * - Debugging becomes predictable
 *
 * Parallel execution would require dynamic ports and isolated fixtures,
 * so we intentionally cap Vitest at a single worker for now.
 *
 * Projects separate unit, e2e (Playwright), and electron tests with
 * appropriate timeouts for each test type.
 */

export default defineConfig({
	test: {
		// Shared settings for all test types
		globals: true,
		environment: "node",
		setupFiles: ["./tests/utils/vitest-setup.js"],
		// Stop test execution on first failure
		bail: 3,
		// Automatically restore all mocks after each test to prevent leaks
		restoreAllMocks: true,

		// Shared exclude patterns
		exclude: [
			"**/node_modules/**",
			"**/dist/**",
			"tests/unit/mocks/**",
			"tests/unit/helpers/**",
			"tests/electron/helpers/**",
			"tests/e2e/helpers/**",
			"tests/e2e/mocks/**",
			"tests/configs/**",
			"tests/utils/**"
		],

		// Projects with specific configurations per test type
		projects: [
			{
				resolve: { alias },
				test: {
					name: "unit",
					globals: true,
					environment: "node",
					setupFiles: ["./tests/utils/vitest-setup.js"],
					include: ["tests/unit/**/*_spec.{js,mjs}"],
					testTimeout: 20000,
					hookTimeout: 10000
				}
			},
			{
				test: {
					name: "e2e",
					globals: true,
					environment: "node",
					// app.mjs must run natively, not inside Vite's module loader.
					server: { deps: { external: [/tests\/e2e\/helpers\//] } },
					setupFiles: ["./tests/utils/vitest-setup.js"],
					include: ["tests/e2e/**/*_spec.js"],
					testTimeout: 60000,
					hookTimeout: 30000
				}
			},
			{
				test: {
					name: "electron",
					globals: true,
					environment: "node",
					setupFiles: ["./tests/utils/vitest-setup.js"],
					include: ["tests/electron/**/*_spec.js"],
					testTimeout: 120000,
					hookTimeout: 30000
				}
			}
		],

		// Coverage configuration
		coverage: {
			provider: "v8",
			autoAttachSubprocess: true,
			reporter: ["lcov", "text"],
			include: [
				"clientonly/**/*.{js,mjs}",
				"js/**/*.{js,mjs}",
				"defaultmodules/**/*.{js,mjs}",
				"serveronly/**/*.{js,mjs}"
			],
			exclude: [
				"**/node_modules/**",
				"**/tests/**",
				"**/dist/**"
			]
		},

		/*
		 * Pool settings for isolated test execution. Keep maxWorkers at 1 so
		 * port 8080 and shared fixtures remain safe across the full suite.
		 */
		pool: "forks",
		maxWorkers: 1,
		isolate: true
	}
});
