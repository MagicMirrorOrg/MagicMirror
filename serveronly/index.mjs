import "../js/alias-resolver.mjs";
import Log from "../js/logger.mjs";
import app from "../js/app.mjs";
import { getServerPort } from "#server_functions";

const startServer = async () => {
	const config = await app.start();
	const bindAddress = config.address ? config.address : "localhost";
	const httpType = config.useHttps ? "https" : "http";
	Log.info(`\n>>>   Ready to go! Please point your browser to: ${httpType}://${bindAddress}:${getServerPort(config)}   <<<`);
};

startServer();
