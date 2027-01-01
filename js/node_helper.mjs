import express from "express";
import Log from "logger";

/**
 * Check if a config entry belongs to a module. The configured name may include
 * a subpath like `folder/MMM-Test`, the module name is only the last part.
 * @param {object} moduleConfig - Entry of the modules array in the config.
 * @param {string} moduleName - Name of the module.
 * @returns {boolean} True if the entry belongs to the module.
 */
const isConfigOfModule = (moduleConfig, moduleName) => moduleConfig.module?.split("/").at(-1) === moduleName;

/**
 * Provides the base lifecycle and communication API for server-side modules.
 */
class NodeHelper {

	/**
	 * Lifecycle hook for module-specific setup. The default implementation only logs.
	 */
	init () {
		Log.log("Initializing new module helper ...");
	}

	/**
	 * Lifecycle hook called after the module helper has loaded.
	 */
	loaded () {
		Log.log(`Module helper loaded: ${this.name}`);
	}

	/**
	 * Lifecycle hook called when the module helper starts.
	 */
	start () {
		Log.log(`Starting module helper: ${this.name}`);
	}

	/**
	 * Called when the MagicMirror² server receives a `SIGINT`
	 * Close any open connections, stop any sub-processes and
	 * gracefully exit the module.
	 */
	stop () {
		Log.log(`Stopping module helper: ${this.name}`);
	}

	/**
	 * This method is called when a socket notification arrives.
	 * @param {string} notification The identifier of the notification.
	 * @param {object} payload The payload of the notification.
	 */
	socketNotificationReceived (notification, payload) {
		Log.log(`${this.name} received a socket notification: ${notification} - Payload: ${payload}`);
	}

	/**
	 * Set the module name.
	 * @param {string} name Module name.
	 */
	setName (name) {
		this.name = name;
	}

	/**
	 * Set the module path.
	 * @param {string} path Module path.
	 */
	setPath (path) {
		this.path = path;
	}

	/**
	 * Return this module's configuration from the server-side config.
	 * @returns {object} The server module config, or an empty object.
	 */
	getServerModuleConfig () {
		const configuredModules = global.config?.modules ?? [];
		const currentModule = configuredModules.find((configuredModule) => isConfigOfModule(configuredModule, this.name));
		const serverModuleConfig = currentModule?.config ?? {};

		return serverModuleConfig;
	}

	/**
	 * Sends a socket notification to the browser-side module.
	 * @param {string} notification The notification identifier.
	 * @param {unknown} payload The notification payload.
	 */
	sendSocketNotification (notification, payload) {
		this.io.of(this.name).emit(notification, payload);
	}

	/**
	 * Sets the Express app used to serve module files.
	 * @param {import("express").Express} app The Express app.
	 */
	setExpressApp (app) {
		this.expressApp = app;

		app.use(`/${this.name}`, express.static(`${this.path}/public`));
	}

	/**
	 * Sets Socket.IO and registers the module connection handler.
	 * @param {import("socket.io").Server} io The Socket.IO server.
	 */
	setSocketIO (io) {
		this.io = io;

		Log.log(`Connecting socket for: ${this.name}`);

		io.of(this.name).on("connection", (socket) => {
			socket.onAny((notification, payload) => {
				this.socketNotificationReceived(notification, payload);
			});
		});
	}

	/**
	 * Check the status of a fetch response.
	 * @param {Response} response The fetch response.
	 * @returns {Response} The fetch response if ok.
	 */
	static checkFetchStatus (response) {
		// response.status >= 200 && response.status < 300
		if (response.ok) {
			return response;
		} else {
			throw Error(response.statusText);
		}
	}

	/**
	 * Look at the specified error and return an appropriate error type, that
	 * can be translated to a detailed error message
	 * @param {Error} error the error from fetching something
	 * @returns {string} the string of the detailed error message in the translations
	 */
	static checkFetchError (error) {
		let error_type = "MODULE_ERROR_UNSPECIFIED";
		if (error.code === "EAI_AGAIN") {
			error_type = "MODULE_ERROR_NO_CONNECTION";
		} else {
			const message = typeof error.message === "string" ? error.message.toLowerCase() : "";
			if (message.includes("unauthorized") || message.includes("http 401") || message.includes("http 403")) {
				error_type = "MODULE_ERROR_UNAUTHORIZED";
			}
		}
		return error_type;
	}

	/**
	 * Create a new NodeHelper subclass with the given module definition.
	 * @param {object} moduleDefinition Methods and properties for the helper.
	 * @returns {typeof NodeHelper} A new subclass of NodeHelper.
	 */
	static create (moduleDefinition) {
		return class extends NodeHelper {
			constructor () {
				super();
				Object.assign(this, moduleDefinition);
				this.init();
			}
		};
	}
}

export { NodeHelper as default, NodeHelper as "module.exports" };
