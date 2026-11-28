import "./alias-resolver.js";
import Log from "./logger.js";
import { checkConfigFile, ConfigError } from "./utils.mjs";

try {
	checkConfigFile();
} catch (error) {
	if (error instanceof ConfigError) {
		Log.error(error.message);
	} else {
		const message = error?.message ?? error;
		Log.error(`Unexpected error: ${message}`);
	}
	process.exit(1);
}
