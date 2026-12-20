import fs from "node:fs";
import path from "node:path";
import NodeHelper from "node_helper";
import defaultModules from "../defaultmodules.mjs";
import GitHelper from "./git_helper.js";
import UpdateHelper from "./update_helper.js";

const ONE_MINUTE = 60 * 1000;

/**
 * Coordinates update checks and notifications for the update module.
 */
export default class extends NodeHelper {
	config = {};

	updateTimer = null;

	updateProcessStarted = false;

	gitHelper = new GitHelper();

	updateHelper = null;

	/**
	 * Gets the modules that should be checked for updates.
	 * @param {string[]} modules Module names provided by the browser module.
	 * @returns {string[]} Module names to check.
	 */
	getModules (modules) {
		if (this.config.useModulesFromConfig) {
			return modules;
		} else {
			// get modules from modules-directory
			const moduleDir = path.normalize(`${global.root_path}/modules`);
			const getDirectories = (source) => {
				return fs.readdirSync(source, { withFileTypes: true })
					.filter((dirent) => dirent.isDirectory() && dirent.name !== "default")
					.map((dirent) => dirent.name);
			};
			return getDirectories(moduleDir);
		}
	}

	/**
	 * Registers modules and MagicMirror with the git helper.
	 * @param {string[]} modules Module names provided by the browser module.
	 * @returns {Promise<void>}
	 */
	async configureModules (modules) {
		for (const moduleName of this.getModules(modules)) {
			if (!this.ignoreUpdateChecking(moduleName)) {
				await this.gitHelper.add(moduleName);
			}
		}

		if (!this.ignoreUpdateChecking("MagicMirror")) {
			await this.gitHelper.add("MagicMirror");
		}
	}

	/**
	 * Handles update-related socket notifications.
	 * @param {string} notification The notification identifier.
	 * @param {unknown} payload The notification payload.
	 * @returns {Promise<void>}
	 */
	async socketNotificationReceived (notification, payload) {
		switch (notification) {
			case "CONFIG": {
				const serverConfig = this.getServerModuleConfig();
				this.config = {
					...payload, // Client config including defaults
					...serverConfig, // Server config overrides client values
					// Never accept update commands from the client.
					updates: serverConfig.updates ?? []
				};
				this.updateHelper = new UpdateHelper(this.config);
				break;
			}
			case "MODULES":
				// if this is the 1st time thru the update check process
				if (!this.updateProcessStarted) {
					this.updateProcessStarted = true;
					await this.configureModules(payload);
					await this.performFetch();
				}
				break;
			case "SCAN_UPDATES":
				// 1st time of check allows to force new scan
				if (this.updateProcessStarted) {
					clearTimeout(this.updateTimer);
					await this.performFetch();
				}
				break;
		}
	}

	/**
	 * Checks repository status, sends notifications, and runs configured updates.
	 * @returns {Promise<void>}
	 */
	async performFetch () {
		const repos = await this.gitHelper.getRepos();

		for (const repo of repos) {
			this.sendSocketNotification("REPO_STATUS", repo);
		}

		const updates = await this.gitHelper.checkUpdates();

		if (this.config.sendUpdatesNotifications && updates.length) {
			this.sendSocketNotification("UPDATES", updates);
		}

		if (updates.length && this.updateHelper) {
			const updateResult = await this.updateHelper.parse(updates);
			for (const update of updateResult) {
				if (update.updated || update.error) {
					this.sendSocketNotification("UPDATE_STATUS", update);
				}
			}
		}

		this.scheduleNextFetch(this.config.updateInterval);
	}

	/**
	 * Schedules the next update check.
	 * @param {number} delay Delay until the next check in milliseconds.
	 * @returns {void}
	 */
	scheduleNextFetch (delay) {
		clearTimeout(this.updateTimer);

		this.updateTimer = setTimeout(
			() => {
				this.performFetch();
			},
			Math.max(delay, ONE_MINUTE)
		);
	}

	/**
	 * Checks whether updates should be skipped for a module.
	 * @param {string} moduleName The module name.
	 * @returns {boolean} True when update checks should be skipped.
	 */
	ignoreUpdateChecking (moduleName) {
		// Should not check for updates for default modules
		if (defaultModules.includes(moduleName)) {
			return true;
		}

		// Should not check for updates for ignored modules
		if (this.config.ignoreModules.includes(moduleName)) {
			return true;
		}

		// The rest of the modules that passes should check for updates
		return false;
	}
}
