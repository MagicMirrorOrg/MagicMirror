import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import express from "express";
import helmet from "helmet";
import { Server as SocketServer } from "socket.io";
import Log from "./logger.mjs";
import { ipAccessControl, socketIpAccessControl } from "./ip_access_control.mjs";
import vendor from "./vendor.mjs";
import { getHtml, getVersion, getEnvVars, getEnvVarsAsObj, getServerPort, getConfigFilePath, cors } from "#server_functions";

const isPrivateConfigFile = (requestPath, privateFiles) => {
	try {
		const decodedPath = decodeURIComponent(requestPath).replaceAll("\\", "/");
		const filename = path.posix.basename(path.posix.normalize(decodedPath));
		const normalizedFilename = filename.split(":")[0].replace(/[. ]+$/, "").toLowerCase();
		return privateFiles.has(normalizedFilename);
	} catch {
		return false;
	}
};

/**
 * Server
 */
class Server {
	#configObj;

	#config;

	#app;

	#port;

	#serverSockets = new Set();

	#server = null;

	/**
	 * @param {object} configObj The MM config full and redacted
	 */
	constructor (configObj) {
		this.#configObj = configObj;
		this.#config = configObj.fullConf;
		this.#app = express();
		this.#port = getServerPort(this.#config);
	}

	/**
	 * Opens the server for incoming connections
	 * @returns {Promise} A promise that is resolved when the server listens to connections
	 */
	open () {
		const config = this.#config;
		const app = this.#app;
		const port = this.#port;
		const configObj = this.#configObj;
		const serverSockets = this.#serverSockets;
		const protocol = config.useHttps ? "https" : "http";
		const originHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
		const useWildcardAddress = ["0.0.0.0", "::"].includes(config.address);
		if (config.address && !useWildcardAddress) {
			originHosts.add(config.address.includes(":") ? `[${config.address}]` : config.address);
		}
		const allowedOrigins = new Set([...originHosts].map((host) => new URL(`${protocol}://${host}:${port}`).origin));
		if (Array.isArray(config.allowedOrigins)) {
			for (const origin of config.allowedOrigins) {
				try {
					const parsedOrigin = new URL(origin);
					if (!["http:", "https:"].includes(parsedOrigin.protocol)) throw new Error("Unsupported origin protocol");
					allowedOrigins.add(parsedOrigin.origin);
				} catch {
					Log.warn(`Invalid allowed origin: ${origin}`);
				}
			}
		}
		const allowedIpOrigin = useWildcardAddress ? { protocol: `${protocol}:`, port: new URL(`${protocol}://localhost:${port}`).port } : undefined;

		return new Promise((resolve) => {
			if (config.useHttps) {
				const options = {
					key: fs.readFileSync(config.httpsPrivateKey),
					cert: fs.readFileSync(config.httpsCertificate)
				};
				this.#server = https.Server(options, app);
			} else {
				this.#server = http.Server(app);
			}
			const io = new SocketServer(this.#server, {
				allowRequest: socketIpAccessControl(config.ipWhitelist, { trustedProxies: config.trustedProxies, allowedOrigins, allowedIpOrigin }),
				allowEIO3: true,
				pingInterval: 120000, // server → client ping every 2 mins
				pingTimeout: 120000 // wait up to 2 mins for client pong
			});

			this.#server.on("connection", (socket) => {
				serverSockets.add(socket);
				socket.on("close", () => {
					serverSockets.delete(socket);
				});
			});

			Log.log(`Starting server on port ${port} ... `);

			// Add explicit error handling BEFORE calling listen so we can give user-friendly feedback
			this.#server.once("error", (err) => {
				if (err && err.code === "EADDRINUSE") {
					const bindAddr = config.address || "localhost";
					const portInUseMessage = [
						"",
						"────────────────────────────────────────────────────────────────",
						` PORT IN USE: ${bindAddr}:${port}`,
						"",
						" Another process (most likely another MagicMirror instance)",
						" is already using this port.",
						"",
						" Stop the other process (free the port) or use a different port.",
						"────────────────────────────────────────────────────────────────"
					].join("\n");
					Log.error(portInUseMessage);
					return;
				}

				Log.error("Failed to start server:", err);
			});

			this.#server.listen(port, config.address || "localhost");

			if (config.ipWhitelist instanceof Array && config.ipWhitelist.length === 0) {
				Log.warn("You're using a full whitelist configuration to allow for all IPs");
			}

			app.use(ipAccessControl(config.ipWhitelist, { trustedProxies: config.trustedProxies, allowedOrigins, allowedIpOrigin }));
			app.use(helmet(config.httpHeaders));
			app.use("/js", express.static(import.meta.dirname));

			const configBase = path.basename(getConfigFilePath());
			const configEnvBase = `${configBase.replace(/\.[^.]*$/, "")}.env`;
			const privateConfigFiles = new Set(["config.js", "config.env", configBase, configEnvBase].map((filename) => filename.toLowerCase()));
			app.use("/config", (req, res, next) => {
				res.set("Cross-Origin-Resource-Policy", "same-origin");
				if (isPrivateConfigFile(req.path, privateConfigFiles)) {
					return res.sendStatus(404);
				}
				return next();
			});

			const directories = ["/config", "/css", "/favicon.svg", "/defaultmodules", "/modules", "/node_modules/animate.css", "/node_modules/@fontsource", "/node_modules/@fortawesome", "/node_modules/suncalc", "/translations", "/tests/configs", "/tests/mocks"];
			for (const value of Object.values(vendor)) {
				const dirArr = value.split("/");
				if (dirArr[0] === "node_modules") directories.push(`/${dirArr[0]}/${dirArr[1]}`);
			}
			// The modules directory is configurable. Never serve the root path itself.
			const modulesDir = path.posix.join("/", getEnvVarsAsObj().modulesDir).replace(/\/$/, "");
			if (modulesDir) directories.push(modulesDir);
			const uniqDirs = [...new Set(directories)];

			for (const directory of uniqDirs) {
				app.use(directory, express.static(path.resolve(global.root_path + directory)));
			}

			const startUp = new Date();
			const getStartup = (req, res) => res.send(startUp);

			const getConfig = (req, res) => {
				const obj = configObj.redactedConf;
				// Functions can't survive JSON.stringify, so we wrap them in a
				// tagged object { __mmFunction: "<source>" }. The client-side
				// JSON reviver in main.js recognizes this tag and reconstructs
				// the live function from the source string.
				const jsonString = JSON.stringify(obj, (key, value) => {
					if (typeof value === "function") {
						return { __mmFunction: value.toString() };
					}
					return value;
				});
				res.set("Content-Type", "application/json");
				res.send(jsonString);
			};

			app.get("/config", (req, res) => getConfig(req, res));

			app.get("/cors", async (req, res) => await cors(req, res));

			app.get("/version", (req, res) => getVersion(req, res));

			app.get("/startup", (req, res) => getStartup(req, res));

			app.get("/env", (req, res) => getEnvVars(req, res));

			app.get("/", (req, res) => getHtml(req, res));

			// Reload endpoint for watch mode - triggers browser reload
			app.get("/reload", (req, res) => {
				Log.info("Reload request received, notifying all clients");
				io.emit("RELOAD");
				res.status(200).send("OK");
			});

			// Run after express.static: missing CSS gets a CSS-typed 404 instead of
			// Express's default HTML 404, which browsers report as a MIME mismatch.
			// Limited to core directories so node helper routes registered later still work.
			const handleMissingStylesheet = (req, res, next) => {
				if (path.extname(req.path).toLowerCase() !== ".css") {
					return next();
				}

				res.status(404).type("text/css").send("");
			};
			app.use(uniqDirs, handleMissingStylesheet);

			this.#server.on("listening", () => {
				resolve({
					app,
					io
				});
			});
		});
	}

	/**
	 * Closes the server and destroys all lingering connections to it.
	 * @returns {Promise} A promise that resolves when server has successfully shut down
	 */
	close () {
		return new Promise((resolve) => {
			for (const socket of this.#serverSockets.values()) {
				socket.destroy();
			}
			this.#server.close(resolve);
		});
	}
}

export default Server;
