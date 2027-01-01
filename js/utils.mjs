import fs from "node:fs";
import path from "node:path";
import { loadEnvFile } from "node:process";
import { styleText } from "node:util";
import Module from "node:module";
import globals from "globals";
import { Linter } from "eslint";
import Log from "./logger.mjs";
import defaults from "./defaults.mjs";
import { clock as deprecatedClock, configs as deprecatedConfigs } from "./deprecated.mjs";
import { getConfigFilePath } from "#server_functions";

const modulePositions = []; // will get list from index.html
const regionRegEx = /"region ([^"]*)/i;
const indexFileName = "index.html";
const linter = new Linter();

/**
 * Represents an error found in the MagicMirror configuration.
 */
class ConfigError extends Error {

	/**
	 * Creates a configuration error.
	 * @param {string} message The error message.
	 */
	constructor (message) {
		super(message);
		this.name = "ConfigError";
	}
}

/**
 * Loads an optional environment file next to a config file.
 * Missing files are ignored; other errors produce a warning.
 * @param {string} configFile - Path to the config file.
 * @returns {void}
 */
const loadOptionalEnvFile = (configFile) => {
	const { dir, name } = path.parse(configFile);
	const envFile = path.join(dir, `${name}.env`);
	try {
		loadEnvFile(envFile);
	} catch (error) {
		if (error.code !== "ENOENT") {
			Log.warn(`Could not load optional environment file ${envFile}: ${error.message}`);
		}
	}
};

/**
 * Executes CommonJS source code from a string and returns its exports.
 * @param {string} src - JavaScript source code.
 * @returns {object} The exported module value.
 */
const requireFromString = (src) => {
	const m = new Module();
	m._compile(src, "");
	return m.exports;
};

/**
 * Checks whether the provided module position exists.
 * @param {string} position - Candidate module position.
 * @returns {boolean} True when the position is known.
 */
const moduleHasValidPosition = (position) => {
	return getModulePositions().includes(position);
};

/**
 * Discovers module positions from index.html and caches them.
 * @returns {Array<string>} Discovered module positions.
 */
const getModulePositions = () => {
	// if not already discovered
	if (modulePositions.length === 0) {
		// get the lines of the index.html
		const lines = fs.readFileSync(indexFileName).toString().split("\n");
		// loop thru the lines
		lines.forEach((line) => {
			// run the regex on each line
			const results = regionRegEx.exec(line);
			// if the regex returned something
			if (results && results.length > 0) {
				// get the position parts and replace space with underscore
				const positionName = results[1].replace(" ", "_");
				// add it to the list only if not already present (avoid duplicates)
				if (!modulePositions.includes(positionName)) {
					modulePositions.push(positionName);
				}
			}
		});
	}
	// return the list to the caller
	return modulePositions;
};

/**
 * Checks the config for deprecated options and throws a warning in the logs
 * if it encounters one option from the deprecated.mjs list
 * @param {object} userConfig The user config
 */
const checkDeprecatedOptions = (userConfig) => {
	// check for deprecated core options
	const deprecatedOptions = deprecatedConfigs;
	const usedDeprecated = deprecatedOptions.filter((option) => userConfig.hasOwnProperty(option));
	if (usedDeprecated.length > 0) {
		Log.warn(`WARNING! Your config is using deprecated option(s): ${usedDeprecated.join(", ")}. Check README and Documentation for more up-to-date ways of getting the same functionality.`);
	}

	// check for deprecated module options
	for (const element of userConfig.modules) {
		if (element.module === "clock" && element.config !== undefined) {
			const usedDeprecatedModuleOptions = deprecatedClock.filter((option) => element.config.hasOwnProperty(option));
			if (usedDeprecatedModuleOptions.length > 0) {
				Log.warn(`WARNING! Your config for module ${element.module} is using deprecated option(s): ${usedDeprecatedModuleOptions.join(", ")}. Check README and Documentation for more up-to-date ways of getting the same functionality.`);
			}
		}
	}
};

/**
 * Sets environment variables in the configObj
 * @param {object} configObj The configuration
 */
const setEnvVarsInConfig = (configObj) => {
	if (process.env.MM_MODULES_DIR) {
		configObj.foreignModulesDir = process.env.MM_MODULES_DIR.replace(`${global.root_path}/`, "");
	}
	if (process.env.MM_CUSTOMCSS_FILE) {
		configObj.customCss = process.env.MM_CUSTOMCSS_FILE.replace(`${global.root_path}/`, "");
	}
};

/**
 * Loads the config file, merges it with the defaults, and validates the module structure.
 * @returns {{ fullConf: object, redactedConf: object }} The full and redacted configurations.
 */
const loadConfig = () => {
	Log.log("Loading config ...");

	if (global.mmTestMode) {
		// if we are running in test mode
		defaults.address = "0.0.0.0";
	}

	// For this check proposed to TestSuite
	// https://forum.magicmirror.builders/topic/1456/test-suite-for-magicmirror/8
	const configFilename = getConfigFilePath();
	const templateFile = `${configFilename}.template`;

	// check if templateFile exists
	try {
		fs.accessSync(templateFile, fs.constants.F_OK);
		Log.warn("config.js.template files are deprecated and not used anymore. You can use variables inside config.js so copy the template file content into config.js if needed.");
	} catch {
		// no action
	}

	loadOptionalEnvFile(configFilename);

	// Load config.js and catch errors if not accessible
	let configContent;
	try {
		configContent = fs.readFileSync(configFilename, "utf-8");
	} catch (error) {
		if (error.code === "ENOENT") {
			throw new ConfigError(`Could not find config file: ${configFilename}`);
		}
		if (error.code === "EACCES") {
			throw new ConfigError(`No permission to read config file: ${configFilename}`);
		}
		throw new ConfigError(`Cannot access config file: ${configFilename}\n${error.message}`);
	}

	try {
		let configContentFull = configContent;
		let configContentRedacted = configContent;
		Object.keys(process.env).forEach((env) => {
			// Use a function, because a replacement string would interpret special patterns like "$$" in the value
			configContentFull = configContentFull.replaceAll(`\${${env}}`, () => process.env[env]);
			if (env.startsWith("SECRET_")) {
				configContentRedacted = configContentRedacted.replaceAll(`"\${${env}}"`, `"**${env}**"`);
				configContentRedacted = configContentRedacted.replaceAll(`\${${env}}`, `**${env}**`);
			} else {
				configContentRedacted = configContentRedacted.replaceAll(`\${${env}}`, () => process.env[env]);
			}
		});
		checkConfigSyntax(configFilename, configContentFull);
		const userConfig = requireFromString(configContentFull);
		const configObj = {
			redactedConf: Object.assign({}, defaults, requireFromString(configContentRedacted)),
			fullConf: Object.assign({}, defaults, userConfig)
		};

		if (Object.keys(userConfig ?? {}).length === 0) {
			Log.error("WARNING! Config file appears empty, maybe missing module.exports last line?");
		}

		setEnvVarsInConfig(configObj.fullConf);
		setEnvVarsInConfig(configObj.redactedConf);

		configObj.fullConf.modulePositions = getModulePositions();
		configObj.redactedConf.modulePositions = configObj.fullConf.modulePositions;

		validateModulePositions(configObj.fullConf);
		checkDeprecatedOptions(configObj.fullConf);

		return configObj;

	} catch (error) {
		if (error instanceof ConfigError) {
			throw error;
		}
		throw new ConfigError(`Cannot load config file: ${configFilename}\n${error.message}`);
	}
};

/**
 * Runs the ESLint checks configured for the config file.
 * @param {string} configFileName - The filename shown in lint messages.
 * @param {string} configFileContent - The config file content to lint.
 * @throws {ConfigError} When ESLint reports problems.
 */
const checkConfigSyntax = (configFileName, configFileContent) => {
	Log.info(`Checking config file ${configFileName} ...`);

	const errors = linter.verify(
		configFileContent,
		{
			languageOptions: {
				ecmaVersion: "latest",
				globals: {
					...globals.browser,
					...globals.node
				}
			},
			rules: {
				"no-sparse-arrays": "error",
				"no-undef": "error"
			}
		},
		configFileName
	);
	if (errors.length > 0) {
		throw new ConfigError(formatConfigSyntaxErrors(errors));
	}

	Log.info(styleText("green", "Your configuration file doesn't contain syntax errors :)"));
};

/**
 * Formats ESLint messages for the config syntax error output.
 * @param {Array<object>} errors - ESLint messages returned by `linter.verify`.
 * @returns {string} A user-facing error message.
 */
const formatConfigSyntaxErrors = (errors) => {
	let errorMessage = "Your configuration file contains syntax errors :(";

	for (const error of errors) {
		errorMessage += `\nLine ${error.line} column ${error.column}: ${error.message}`;
	}

	return errorMessage;
};

/**
 * Validates the modules array in the config object.
 * Checks that:
 *  - `modules` is an array
 *  - every entry has a `module` property of type string
 *  - every entry's `position` (if set) is a known region from index.html
 *
 * Unknown positions produce a warning; structural errors throw an error so the
 * outer validation flow can decide how to report and terminate.
 * @param {object} data - The full config object to validate.
 * @throws {ConfigError} When the modules structure is invalid.
 */
const validateModulePositions = (data) => {
	Log.info("Checking modules structure configuration ...");

	const positionList = getModulePositions();

	// `modules` always exists (defaults.js provides a default array), but guard against it being overridden with a non-array value
	if (data.modules !== undefined && !Array.isArray(data.modules)) {
		throw new ConfigError("This module configuration contains errors:\nmodules must be an array");
	}

	// Validate each module entry
	for (const [index, mod] of (data.modules ?? []).entries()) {
		// Each module entry must be an object so we can safely inspect its fields
		if (mod === null || typeof mod !== "object" || Array.isArray(mod)) {
			throw new ConfigError(`This module configuration contains errors:\n${JSON.stringify(mod, null, 2)}\nmodule entry must be an object`);
		}

		// `module` (the module name) is required and must be a string
		if (typeof mod.module !== "string") {
			throw new ConfigError(`This module configuration contains errors:\n${JSON.stringify(mod, null, 2)}\nmodule: must be a string`);
		}

		// `position` is optional, but must be a string when provided
		if (mod.position !== undefined && typeof mod.position !== "string") {
			throw new ConfigError(`This module configuration contains errors:\n${JSON.stringify(mod, null, 2)}\nposition: must be a string`);
		}

		// `position` is optional, but when set it must match a known region
		if (mod.position && !positionList.includes(mod.position)) {
			Log.warn(`Module ${index} ("${mod.module}") uses unknown position: "${mod.position}"`);
			Log.warn(`Known positions are: ${positionList.join(", ")}`);
		}
	}

	Log.info(styleText("green", "Your modules structure configuration doesn't contain errors :)"));
};

export { loadConfig, moduleHasValidPosition, ConfigError };
