const defaults = {
	address: "localhost",
	port: 8080,
	basePath: "/",
	useHttps: false, // Support HTTPS or not, default "false" will use HTTP
	httpsPrivateKey: "", // HTTPS private key path, only required when useHttps is true
	httpsCertificate: "", // HTTPS Certificate path, only required when useHttps is true
	tls: null, // Legacy compatibility option for Electron URL selection (prefer useHttps)
	electronOptions: {},
	electronSwitches: [],
	ignoreXOriginHeader: false, // Remove X-Frame-Options response header in Electron
	ignoreContentSecurityPolicy: false, // Remove Content-Security-Policy response header in Electron
	ipWhitelist: ["127.0.0.1", "::ffff:127.0.0.1", "::1"],
	trustedProxies: [],	// Only needed behind a reverse proxy.
	allowedOrigins: [], // Browser URL used behind a reverse proxy, e.g. ["https://magicmirror.example.com"]
	cors: "disabled", // or "allowAll" or "allowWhitelist"
	corsDomainWhitelist: [], // example: ["api.mapbox.com"]
	corsSecretWhitelist: {}, // example: { "api.mapbox.com": ["SECRET_MAPBOX_TOKEN"] }
	watchTargets: [],

	language: "en",
	logLevel: ["INFO", "LOG", "WARN", "ERROR"],
	timeFormat: 24,
	units: "metric",
	zoom: 1,
	customCss: "config/custom.css",
	foreignModulesDir: "modules",
	defaultModulesDir: "defaultmodules",
	// httpHeaders used by helmet, see https://helmetjs.github.io/. You can add other/more object values by overriding this in config.js,
	// e.g. you need to add `frameguard: false` for embedding MagicMirror in another website, see https://github.com/MagicMirrorOrg/MagicMirror/issues/2847
	// `referrerPolicy: same-origin` replaces helmet's `no-referrer`, which makes browsers send `Origin: null` on same-origin form POSTs, see https://github.com/MagicMirrorOrg/MagicMirror/issues/4362
	httpHeaders: { contentSecurityPolicy: false, crossOriginOpenerPolicy: false, crossOriginEmbedderPolicy: false, crossOriginResourcePolicy: false, originAgentCluster: false, referrerPolicy: { policy: "same-origin" } },

	// properties for checking if server is alive and has same startup-timestamp, the check is per default enabled
	// (interval 30 seconds). If startup-timestamp has changed the client reloads the magicmirror webpage.
	checkServerInterval: 30 * 1000,
	reloadAfterServerRestart: false,

	modules: [
		{
			module: "updatenotification",
			position: "top_center"
		},
		{
			module: "helloworld",
			position: "upper_third",
			classes: "large thin",
			config: {
				text: "MagicMirror²"
			}
		},
		{
			module: "helloworld",
			position: "middle_center",
			config: {
				text: "Please create a config file or check the existing one for errors."
			}
		},
		{
			module: "helloworld",
			position: "middle_center",
			classes: "small dimmed",
			config: {
				text: "See README for more information."
			}
		},
		{
			module: "helloworld",
			position: "middle_center",
			classes: "xsmall",
			config: {
				text: "If you get this message while your config file is already created,<br>" + "it probably contains an error. To validate your config file run in your MagicMirror² directory<br>" + "<pre>node --run config:check</pre>"
			}
		},
		{
			module: "helloworld",
			position: "bottom_bar",
			classes: "xsmall dimmed",
			config: {
				text: "https://magicmirror.builders/"
			}
		}
	]
};

export default defaults;
