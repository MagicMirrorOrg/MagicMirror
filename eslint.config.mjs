import { defineConfig, globalIgnores } from "eslint/config";
import css from "@eslint/css";
import globals from "globals";
import { flatConfigs as importX } from "eslint-plugin-import-x";
import js from "@eslint/js";
import { configs as jsdocConfigs } from "eslint-plugin-jsdoc";
import markdown from "@eslint/markdown";
import { configs as packageJsonConfigs } from "eslint-plugin-package-json";
import playwright from "eslint-plugin-playwright";
import stylistic from "@stylistic/eslint-plugin";
import vitest from "@vitest/eslint-plugin";

export default defineConfig([
	globalIgnores(["config/**", "coverage/**", "modules/**/*", "tests/configs/config_variables.js", "tests/mocks/**/package.json", "defaultmodules/*/package.json"]),
	{
		files: ["**/*.css"],
		language: "css/css",
		plugins: { css },
		extends: ["css/recommended"],
		rules: {
			"css/no-invalid-properties": ["error", { allowUnknownVariables: true }],
			"css/use-baseline": "off"
		}
	},
	{
		files: ["**/*.md"],
		plugins: { markdown },
		language: "markdown/gfm",
		extends: ["markdown/recommended"],
		rules: {
			"markdown/no-missing-label-refs": "off"
		}
	},
	{
		files: ["**/*.{js,mjs,cjs}"],
		languageOptions: {
			ecmaVersion: "latest",
			globals: {
				...globals.browser,
				...globals.node,
				Log: "readonly",
				MM: "readonly",
				Module: "readonly",
				moment: "readonly"
			}
		},
		extends: [importX.recommended, js.configs.recommended, jsdocConfigs["flat/recommended"], stylistic.configs.all],
		rules: {
			"@stylistic/arrow-parens": ["error", "always"],
			"@stylistic/brace-style": "off",
			"@stylistic/dot-location": ["error", "property"],
			"@stylistic/implicit-arrow-linebreak": ["error", "beside"],
			"@stylistic/indent": ["error", "tab"],
			"@stylistic/max-statements-per-line": ["error", { max: 2 }],
			"@stylistic/multiline-comment-style": "off",
			"@stylistic/multiline-ternary": ["error", "always-multiline"],
			"@stylistic/newline-per-chained-call": ["error", { ignoreChainWithDepth: 4 }],
			"@stylistic/no-extra-parens": "off",
			"@stylistic/no-tabs": "off",
			"@stylistic/operator-linebreak": ["error", "before"],
			"@stylistic/padded-blocks": "off",
			"@stylistic/quote-props": ["error", "as-needed"],
			"@stylistic/quotes": ["error", "double"],
			"@stylistic/semi": ["error", "always"],
			"@stylistic/space-before-function-paren": ["error", "always"],
			"@stylistic/spaced-comment": "off",
			"dot-notation": "error",
			eqeqeq: ["error", "always", { null: "ignore" }],
			"func-style": ["error", "expression"],
			"import-x/newline-after-import": "error",
			"import-x/first": "error",
			"import-x/order": "error",
			"jsdoc/require-jsdoc": ["warn", { require: { FunctionDeclaration: true, ClassDeclaration: true, MethodDefinition: true } }],
			"max-lines-per-function": ["warn", 400],
			"no-global-assign": "off",
			"no-param-reassign": "error",
			"no-prototype-builtins": "off",
			"no-throw-literal": "error",
			"no-unneeded-ternary": "error",
			"no-useless-return": "error",
			"object-shorthand": ["error", "methods"],
			"prefer-arrow-callback": "error",
			"prefer-const": "error",
			"prefer-template": "error",
			"require-await": "error"
		}
	},
	{
		// Temporary list of files that still need JSDoc. Remove entries as their documentation is completed.
		files: [
			"defaultmodules/weather/providers/brightsky.js",
			"defaultmodules/weather/providers/buienradar.js",
			"defaultmodules/weather/providers/envcanada.js",
			"defaultmodules/weather/providers/fmi.js",
			"defaultmodules/weather/providers/openmeteo.js",
			"defaultmodules/weather/providers/openweathermap.js",
			"defaultmodules/weather/providers/pirateweather.js",
			"defaultmodules/weather/providers/smhi.js",
			"defaultmodules/weather/providers/ukmetofficedatahub.js",
			"defaultmodules/weather/providers/weatherapi.js",
			"defaultmodules/weather/providers/weatherbit.js",
			"defaultmodules/weather/providers/weatherflow.js",
			"defaultmodules/weather/providers/weathergov.js",
			"defaultmodules/weather/providers/yr.js"
		],
		rules: {
			"jsdoc/require-jsdoc": "off"
		}
	},
	{
		files: [
			"js/main.js",
			"js/module.js",
			"js/loader.js",
			"js/socketclient.js",
			"js/translator.js"
		],
		rules: {
			// Browser ESM entry files must always include the file extension in relative imports.
			"import-x/extensions": ["error", "always"],
			// These files are generated at server startup and don't exist in a fresh checkout.
			"import-x/no-unresolved": ["error"]
		}
	},
	{
		files: ["**/*.{js,mjs,cjs}"],
		ignores: [
			"clientonly/index.mjs",
			"js/logger.js",
			"tests/**/*.{js,mjs,cjs}"
		],
		rules: { "no-console": "error" }
	},
	{
		files: ["**/package.json"],
		extends: [packageJsonConfigs.recommended]
	},
	{
		files: ["tests/**/*.{js,mjs,cjs}"],
		languageOptions: {
			globals: {
				...vitest.environments.env.globals
			}
		},
		extends: [vitest.configs.recommended],
		rules: {
			"jsdoc/require-jsdoc": "off",
			"vitest/consistent-test-it": "error",
			"vitest/expect-expect": [
				"error",
				{
					assertFunctionNames: [
						"expect",
						"testElementLength",
						"testTextContain",
						"doTest",
						"runAnimationTest",
						"waitForAnimationClass",
						"assertNoAnimationWithin"
					]
				}
			],
			"vitest/max-nested-describe": ["error", { max: 3 }],
			"vitest/prefer-to-be": "error",
			"vitest/prefer-to-have-length": "error",
			"max-lines-per-function": "off"
		}
	},
	{
		files: ["tests/unit/modules/default/weather/**/*.js"],
		rules: {
			"import-x/namespace": "off",
			"import-x/named": "off",
			"import-x/extensions": "off"
		}
	},
	{
		files: ["tests/mocks/**/node_helper.js", "defaultmodules/**/*.js"],
		rules: {
			// MagicMirror aliases are resolved at runtime by js/alias-resolver.cjs.
			"import-x/no-unresolved": ["error", { ignore: ["^node_helper$", "^logger$"] }]
		}
	},
	{
		files: ["tests/e2e/**/*.js"],
		extends: [playwright.configs["flat/recommended"]],
		rules: {

			/*
			 * Tests use Vitest-style plain beforeAll()/afterAll() calls, not Playwright's
			 * test.beforeAll() style. The rule incorrectly treats all plain hook calls
			 * as the same unnamed type, flagging the second hook as a duplicate.
			 */
			"playwright/no-duplicate-hooks": "off",
			"playwright/no-standalone-expect": "off"
		}
	}
]);
