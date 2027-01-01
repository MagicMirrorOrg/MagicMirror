import path from "node:path";
import { pathToFileURL } from "node:url";
import NodeHelper from "node_helper";
import Log from "logger";
import { getConfiguredModules } from "../../js/module_config.mjs";

const providersDir = path.join(import.meta.dirname, "providers");

export default NodeHelper.create({
	providers: {},
	lastData: {},

	start () {
		Log.log(`Starting node helper for: ${this.name}`);
	},

	async socketNotificationReceived (notification, payload) {
		if (notification === "INIT_WEATHER" && typeof payload === "string") {
			const config = this.getConfiguredWeather(payload);
			if (!config) {
				Log.warn(`Cannot match INIT_WEATHER instance ${payload}`);
				return;
			}
			Log.log(`Received INIT_WEATHER for instance ${payload}`);
			await this.initWeatherProvider(config);
		} else if (notification === "STOP_WEATHER" && typeof payload === "string") {
			if (!this.getConfiguredWeather(payload)) return;
			Log.log(`Received STOP_WEATHER for instance ${payload}`);
			this.stopWeatherProvider(payload);
		}
	},

	/**
	 * Resolves a public instance ID to its server-owned weather configuration.
	 * @param {string} instanceId Public module instance ID.
	 * @returns {object|undefined} Provider configuration, or undefined for an unknown ID.
	 */
	getConfiguredWeather (instanceId) {
		const configuredModule = getConfiguredModules(this.name).find(({ moduleId }) => moduleId === instanceId);
		if (!configuredModule) return undefined;
		return {
			weatherProvider: "openweathermap",
			type: "current",
			lang: global.config?.language ?? "en",
			updateInterval: 10 * 60 * 1000,
			maxNumberOfDays: 5,
			maxEntries: 5,
			initialLoadDelay: 0,
			...configuredModule.config,
			instanceId
		};
	},

	/**
	 * Initialize a weather provider
	 * @param {object} config The configuration object
	 */
	async initWeatherProvider (config) {
		const identifier = typeof config.weatherProvider === "string" ? config.weatherProvider.toLowerCase() : "";
		const instanceId = config.instanceId;

		Log.log(`Attempting to initialize provider ${identifier} for instance ${instanceId}`);

		if (this.providers[instanceId]) {
			Log.log(`Weather provider ${identifier} already initialized for instance ${instanceId}, re-sending WEATHER_INITIALIZED`);
			// Client may have restarted (e.g. page reload) - re-send so it recovers location name
			this.sendSocketNotification("WEATHER_INITIALIZED", {
				instanceId,
				locationName: this.providers[instanceId].locationName
			});
			// Push cached data immediately so reconnecting clients don't wait for next scheduled fetch
			if (this.lastData[instanceId]) {
				this.sendSocketNotification("WEATHER_DATA", this.lastData[instanceId]);
			}
			return;
		}

		try {
			// Reject anything that would resolve outside providersDir (path traversal)
			const providerPath = path.join(providersDir, `${identifier}.js`);
			if (path.dirname(providerPath) !== providersDir) {
				throw new Error(`Unsupported weather provider: ${config.weatherProvider}`);
			}

			// Dynamically load the provider module
			Log.log(`Loading provider from: ${providerPath}`);
			const { default: ProviderClass } = await import(pathToFileURL(providerPath).href);

			// Create provider instance
			const provider = new ProviderClass(config);

			// Set up callbacks before initializing
			provider.setCallbacks(
				(data) => {
					// On data received
					const payload = { instanceId, type: config.type, data, locationName: provider.locationName };
					this.lastData[instanceId] = payload;
					this.sendSocketNotification("WEATHER_DATA", payload);
				},
				(errorInfo) => {
					// On error
					this.sendSocketNotification("WEATHER_ERROR", {
						instanceId,
						error: errorInfo.message || "Unknown error",
						translationKey: errorInfo.translationKey
					});
				}
			);

			await provider.initialize();
			this.providers[instanceId] = provider;

			this.sendSocketNotification("WEATHER_INITIALIZED", {
				instanceId,
				locationName: provider.locationName
			});

			// Start periodic fetching
			provider.start(config.initialLoadDelay);

			Log.log(`Weather provider ${identifier} initialized for instance ${instanceId}`);
		} catch (error) {
			Log.error(`Failed to initialize weather provider ${identifier}:`, error);
			this.sendSocketNotification("WEATHER_ERROR", {
				instanceId,
				error: error.message
			});
		}
	},

	/**
	 * Stop and cleanup a weather provider
	 * @param {string} instanceId The instance identifier
	 */
	stopWeatherProvider (instanceId) {
		const provider = this.providers[instanceId];

		if (provider) {
			Log.log(`Stopping weather provider for instance ${instanceId}`);
			provider.stop();
			delete this.providers[instanceId];
			delete this.lastData[instanceId];
		} else {
			Log.warn(`No provider found for instance ${instanceId}`);
		}
	}
});
