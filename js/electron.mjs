import "./alias-resolver.mjs";
import electron from "electron";
import Log from "./logger.mjs";
import { applyElectronSwitches } from "./electron_helper.mjs";
import { getServerPort } from "#server_functions";

const corePromise = import("./app.mjs").then(({ default: core }) => core);

// Config
let config = process.env.config ? JSON.parse(process.env.config) : {};
// Module to control application life.
const app = electron.app;

/*
 * Per default electron is started with --disable-gpu flag, if you want the gpu enabled,
 * you must set the env var ELECTRON_ENABLE_GPU=1 on startup.
 * See https://www.electronjs.org/docs/latest/tutorial/offscreen-rendering for more info.
 */
if (process.env.ELECTRON_ENABLE_GPU !== "1") {
	app.disableHardwareAcceleration();
}

// Module to create native browser window.
const BrowserWindow = electron.BrowserWindow;

/*
 * Keep a global reference of the window object, if you don't, the window will
 * be closed automatically when the JavaScript object is garbage collected.
 */
let mainWindow;
let rendererCrashCount = 0;
let rendererReloadTimer = null;

/**
 * Create and show the main browser window.
 */
const createWindow = () => {

	/*
	 * see https://www.electronjs.org/docs/latest/api/screen
	 * Create a window that fills the screen's available work area.
	 */
	let electronSize = { width: 800, height: 600 };
	try {
		electronSize = electron.screen.getPrimaryDisplay().workAreaSize;
	} catch {
		Log.warn("Could not get display size, using defaults ...");
	}

	applyElectronSwitches(app.commandLine, config.electronSwitches);
	const electronOptionsDefaults = {
		width: electronSize.width,
		height: electronSize.height,
		icon: "favicon.svg",
		x: 0,
		y: 0,
		darkTheme: true,
		webPreferences: {
			contextIsolation: true,
			nodeIntegration: false,
			zoomFactor: config.zoom
		},
		backgroundColor: "#000000",
		show: false,
		frame: false,
		transparent: true,
		hasShadow: false,
		fullscreen: true
	};

	const electronOptions = Object.assign({}, electronOptionsDefaults, config.electronOptions);

	if (process.env.mmTestMode) {
		electronOptions.show = false;
		electronOptions.fullscreen = false;
	}

	if (process.env.MOCK_DATE !== undefined) {
		// if we are running tests and we want to mock the current date
		const fakeNow = new Date(process.env.MOCK_DATE).valueOf();
		Date = class extends Date {

			/**
			 * Creates a Date, using the mocked time when no arguments are passed.
			 * @param {...unknown} args Date constructor arguments.
			 */
			constructor (...args) {
				if (args.length === 0) {
					super(fakeNow);
				} else {
					super(...args);
				}
			}
		};
		const __DateNowOffset = fakeNow - Date.now();
		const __DateNow = Date.now;
		Date.now = () => __DateNow() + __DateNowOffset;
	}

	// Create the browser window.
	mainWindow = new BrowserWindow(electronOptions);

	/*
	 * and load the index.html of the app.
	 * If config.address is not defined or is an empty string (listening on all interfaces), connect to localhost
	 */

	let prefix;
	if (config.tls || config.useHttps) {
		prefix = "https://";
	} else {
		prefix = "http://";
	}

	if (config.address === undefined || config.address === "" || config.address === "0.0.0.0" || config.address === "::") {
		config.address = "localhost";
	}
	const port = getServerPort(config);
	mainWindow.loadURL(`${prefix}${config.address}:${port}`);

	// Open the DevTools if run with "node --run start:dev"
	if (process.argv.includes("dev")) {
		if (process.env.mmTestMode) {
			// if we are running tests
			const devtools = new BrowserWindow(electronOptions);
			mainWindow.webContents.setDevToolsWebContents(devtools.webContents);
		}
		mainWindow.webContents.openDevTools();
	}

	// simulate mouse move to hide black cursor on start
	mainWindow.webContents.on("dom-ready", () => {
		mainWindow.webContents.sendInputEvent({ type: "mouseMove", x: 0, y: 0 });
	});

	// Set responders for window events.
	mainWindow.on("closed", () => {
		mainWindow = null;
	});

	mainWindow.webContents.on("did-finish-load", () => {
		rendererCrashCount = 0;
	});

	// Auto-recover if the Chromium renderer process crashes or is OOM-killed
	mainWindow.webContents.on("render-process-gone", (event, details) => {
		if (process.env.mmTestMode || details.reason === "clean-exit") return;
		rendererCrashCount += 1;
		const delayMs = Math.min(30000, 3000 * 2 ** (rendererCrashCount - 1));
		Log.error(`Renderer process gone (${details.reason}, exitCode=${details.exitCode}); recreating window in ${delayMs}ms...`);
		if (rendererReloadTimer) clearTimeout(rendererReloadTimer);
		rendererReloadTimer = setTimeout(() => {
			rendererReloadTimer = null;
			if (mainWindow && !mainWindow.isDestroyed()) {
				mainWindow.destroy();
			} else if (!mainWindow) {
				createWindow();
			}
		}, delayMs);
	});

	//remove response headers that prevent sites of being embedded into iframes if configured
	mainWindow.webContents.session.webRequest.onHeadersReceived((details, callback) => {
		let curHeaders = details.responseHeaders;
		if (config.ignoreXOriginHeader) {
			curHeaders = Object.fromEntries(Object.entries(curHeaders).filter((header) => !(/x-frame-options/i).test(header[0])));
		}

		if (config.ignoreContentSecurityPolicy) {
			curHeaders = Object.fromEntries(Object.entries(curHeaders).filter((header) => !(/content-security-policy/i).test(header[0])));
		}

		callback({ responseHeaders: curHeaders });
	});

	if (!process.env.mmTestMode) {
		mainWindow.once("ready-to-show", () => {
			mainWindow.show();
		});
	}
};

// Quit when all windows are closed.
app.on("window-all-closed", () => {
	if (process.env.mmTestMode) {
		// if we are running tests
		app.quit();
	} else {
		createWindow();
	}
});

app.on("activate", () => {

	/*
	 * On OS X it's common to re-create a window in the app when the
	 * dock icon is clicked and there are no other windows open.
	 */
	if (mainWindow === null) {
		createWindow();
	}
});

/*
 * Electron routes SIGINT (and other quit signals) to the app's quit sequence,
 * which triggers this "before-quit" event. This handler calls each
 * node_helper's stop function if it exists.
 * Added to fix #1056 (no method to gracefully shut down modules on exit).
 *
 * Note: this is only used if running Electron. Otherwise
 * core.stop() is called by process.on("SIGINT"... in `app.mjs`
 */
app.on("before-quit", async (event) => {
	Log.log("Shutting down server...");
	if (rendererReloadTimer) {
		clearTimeout(rendererReloadTimer);
		rendererReloadTimer = null;
	}
	event.preventDefault();
	setTimeout(() => {
		process.exit(0);
	}, 3000); // Force-quit after 3 seconds.
	const core = await corePromise;
	await core.stop();
	process.exit(0);
});

/**
 * Handle errors from self-signed certificates
 */
app.on("certificate-error", (event, webContents, url, error, certificate, callback) => {
	event.preventDefault();
	callback(true);
});

/**
 * Bootstrap Electron: launch the client-only viewer and/or the full core application.
 */
const bootstrapElectron = async () => {
	const core = await corePromise;

	if (process.env.clientonly) {
		await app.whenReady();
		Log.log("Launching client viewer application.");
		createWindow();
	}

	/*
	 * Start the core application if server is run on localhost
	 * This starts all node helpers and starts the webserver.
	 */
	if (["localhost", "127.0.0.1", "::1", "::ffff:127.0.0.1", undefined].includes(config.address)) {
		config = await core.start();
		await app.whenReady();
		Log.log("Launching application.");
		createWindow();
	}
};

bootstrapElectron();
