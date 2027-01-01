import Log from "./logger.mjs";

const expandSecretPlaceholders = (value) => (typeof value === "string"
	? value.replaceAll(/\*\*(SECRET_[^*]+)\*\*/g, (placeholder, name) => process.env[name] || placeholder)
	: value);

/**
 * Resolves active module instances without trusting their browser-side configuration.
 * @param {string} moduleName Module name used in the configuration.
 * @returns {{ moduleId: string, moduleIndex: number, browserConfig: object, config: object }[]} Matched module configurations.
 */
export const getConfiguredModules = (moduleName) => {
	const serverModules = global.config?.modules || [];
	const browserModules = global.configRedacted?.modules || serverModules;
	const isActiveModule = (moduleConfig) => moduleConfig.module !== undefined
	  && (moduleConfig.position === undefined || global.config.modulePositions.includes(moduleConfig.position));
	const activeServerModules = serverModules.filter(isActiveModule);
	const activeBrowserModules = browserModules.filter(isActiveModule);

	return activeBrowserModules.flatMap((browserModule, moduleIndex) => {
		const serverModule = activeServerModules[moduleIndex];
		if (browserModule.disabled === true || browserModule.module?.split("/").at(-1) !== moduleName) return [];
		if (!serverModule || serverModule.disabled === true || serverModule.module !== browserModule.module) {
			Log.warn(`Cannot match browser and server configuration for ${moduleName} ${moduleIndex}`);
			return [];
		}

		return [{
			moduleId: String(moduleIndex),
			moduleIndex,
			browserConfig: browserModule.config || {},
			config: serverModule.config || {}
		}];
	});
};

/**
 * Resolves configured entries without trusting the browser's copy of the configuration.
 * @param {string} moduleName Module name used in the configuration.
 * @param {string} collectionName Name of the module config array.
 * @param {object[]} defaultEntries Entries used when the collection is omitted.
 * @returns {{ entryId: string, moduleIndex: number, entry: object, config: object }[]} Matched server entries.
 */
export const getConfiguredModuleEntries = (moduleName, collectionName, defaultEntries = []) => {
	return getConfiguredModules(moduleName).flatMap(({ moduleIndex, browserConfig, config: serverConfig }) => {
		const browserEntries = browserConfig[collectionName] === undefined ? defaultEntries : browserConfig[collectionName];
		const serverEntries = serverConfig[collectionName] === undefined ? defaultEntries : serverConfig[collectionName];
		const entriesMatch = Array.isArray(browserEntries) && Array.isArray(serverEntries)
		  && browserEntries.length === serverEntries.length
		  && browserEntries.every((entry, entryIndex) => expandSecretPlaceholders(entry?.url) === serverEntries[entryIndex]?.url);
		if (!entriesMatch) {
			Log.warn(`Cannot match browser and server ${collectionName} for ${moduleName} ${moduleIndex}`);
			return [];
		}

		return serverEntries.map((entry, entryIndex) => ({
			entryId: `${moduleIndex}:${entryIndex}`,
			moduleIndex,
			entry,
			config: serverConfig
		}));
	});
};
