import ipaddr from "ipaddr.js";
import Log from "./logger.js";

/**
 * Checks if a client IP matches any entry in the whitelist
 * @param {string} clientIp - The IP address to check
 * @param {string[]} whitelist - Array of IP addresses or CIDR ranges
 * @returns {boolean} True if IP is allowed
 */
const isIpInList = (clientIp, whitelist) => {
	try {
		const addr = ipaddr.process(clientIp);

		return whitelist.some((entry) => {
			try {
				// CIDR notation
				if (entry.includes("/")) {
					const [rangeAddr, prefixLen] = ipaddr.parseCIDR(entry);
					return addr.match(rangeAddr, prefixLen);
				}

				// Single IP address - let ipaddr.process normalize both
				const allowedAddr = ipaddr.process(entry);
				return addr.toString() === allowedAddr.toString();
			} catch {
				Log.warn(`Invalid whitelist entry: ${entry}`);
				return false;
			}
		});
	} catch {
		Log.warn(`Failed to parse client IP: ${clientIp}`);
		return false;
	}
};

/**
 * Resolves a client IP for both Express and Socket.IO requests.
 * X-Forwarded-For is client-supplied and therefore ignored by default. It is only trusted when the
 * direct peer itself is a configured trusted proxy; the resolved IP is then the last entry in the
 * chain that is not a trusted proxy (the real client), since trusted proxies append to the right.
 * Falls back to the direct peer IP when the peer is not a trusted proxy. Returns undefined when a
 * trusted proxy does not provide a usable client IP.
 * @param {object} req - Incoming request object (Express request or Socket.IO handshake request)
 * @param {string[]} [trustedProxies] - IP addresses/CIDR ranges of reverse proxies allowed to set X-Forwarded-For
 * @returns {string|undefined} The resolved client IP address, or undefined if the peer address is unavailable
 */
const resolveClientIp = (req, trustedProxies = []) => {
	const directIp = req.socket?.remoteAddress || req.connection?.remoteAddress || req.ip;

	const peerIsTrustedProxy = Array.isArray(trustedProxies) && trustedProxies.length > 0 && isIpInList(directIp, trustedProxies);
	if (!peerIsTrustedProxy) {
		return directIp;
	}

	const forwardedFor = req.headers?.["x-forwarded-for"];
	if (typeof forwardedFor !== "string") {
		return directIp;
	}

	// The trusted proxy appends to the right, so the last non-proxy entry is the real client.
	const forwardedIps = forwardedFor.split(",").map((entry) => entry.trim());
	const clientIp = forwardedIps.findLast((ip) => ip && !isIpInList(ip, trustedProxies));

	return clientIp;
};

/**
 * Checks whether an origin is allowed for the server.
 * @param {string} origin - Origin to check
 * @param {Set<string>} allowedOrigins - Origins derived from the server configuration
 * @param {{protocol: string, port: string}} [allowedIpOrigin] - Protocol and port for the local socket address
 * @param {string} host - Host header to check
 * @returns {boolean} True if the origin is allowed
 */
const isAllowedOrigin = (origin, allowedOrigins, allowedIpOrigin, host) => {
	try {
		const parsedOrigin = new URL(origin);

		if (!allowedOrigins) return false;
		if (allowedOrigins.has(parsedOrigin.origin)) return true;

		if (!allowedIpOrigin
		  || parsedOrigin.protocol !== allowedIpOrigin.protocol
		  || parsedOrigin.port !== allowedIpOrigin.port) {
			return false;
		}

		const parsedHost = new URL(`${allowedIpOrigin.protocol}//${host}`);

		return parsedOrigin.host === parsedHost.host;
	} catch {
		return false;
	}
};

/**
 * Checks whether a Host header is allowed for the server.
 * @param {string} host - Host header to check
 * @param {Set<string>} allowedOrigins - Origins derived from the server configuration
 * @param {{protocol: string, port: string}} [allowedIpOrigin] - Protocol and port for the local socket address
 * @returns {boolean} True if the host is allowed
 */
const isAllowedHost = (host, allowedOrigins, allowedIpOrigin) => {
	if (typeof host !== "string" || !host || (/[\s\\/@?#]/).test(host)) return false;

	for (const allowedOrigin of allowedOrigins) {
		try {
			const protocol = new URL(allowedOrigin).protocol;
			const parsedHost = new URL(`${protocol}//${host}`);

			if (allowedOrigins.has(parsedHost.origin)) return true;

			if (
				allowedIpOrigin
				&& parsedHost.protocol === allowedIpOrigin.protocol
				&& parsedHost.port === allowedIpOrigin.port
			) {
				ipaddr.process(parsedHost.hostname.replace(/^\[|\]$/g, ""));
				return true;
			}
		} catch {
			// Not a valid IP literal or URL
		}
	}

	return false;
};

/**
 * Determines why a request is denied, or null if it is allowed.
 * Enforces same-origin first (CSRF protection), then the optional IP whitelist.
 * @param {object} req - Incoming Express or Socket.IO request
 * @param {string[]} whitelist - Array of allowed IP addresses or CIDR ranges (empty = any IP)
 * @param {string[]} [trustedProxies] - IP addresses/CIDR ranges of reverse proxies allowed to set X-Forwarded-For
 * @param {Set<string>} allowedOrigins - Origins derived from the server configuration
 * @param {{protocol: string, port: string}} [allowedIpOrigin] - Protocol and port for IP-literal origins
 * @returns {string|null} A human-readable denial reason, or null when allowed
 */
const accessDenialReason = (req, whitelist, trustedProxies, allowedOrigins, allowedIpOrigin) => {
	const localAddress = req.socket?.localAddress || req.connection?.localAddress;
	if (allowedOrigins && !isAllowedHost(req.headers?.host, allowedOrigins, allowedIpOrigin, localAddress)) return "Host is not allowed";
	// Strip control characters from the attacker-controlled Origin header before logging it
	if (
		req.headers?.origin
		&& !isAllowedOrigin(
			req.headers.origin,
			allowedOrigins,
			allowedIpOrigin,
			req.headers.host
		)
	) {
		return `Origin ${String(req.headers.origin).replace(/[\r\n]/g, "")} is not allowed`;
	}

	if (Array.isArray(whitelist) && whitelist.length > 0) {
		const clientIp = resolveClientIp(req, trustedProxies);
		if (!clientIp) {
			Log.warn("Could not determine client IP from trusted proxy headers");
			return "Client IP could not be determined";
		}
		if (!isIpInList(clientIp, whitelist)) return `IP ${clientIp} is not allowed`;
	}

	return null;
};

/**
 * Creates an Express middleware enforcing same-origin and the IP whitelist.
 * @param {string[]} whitelist - Array of allowed IP addresses or CIDR ranges
 * @param {string[]|{trustedProxies?: string[], allowedOrigins?: Set<string>}} [options] - Trusted proxies or access options
 * @param {Set<string>} [allowedOrigins] - Origins derived from the server configuration
 * @returns {import("express").RequestHandler} Express middleware function
 */
const ipAccessControl = (whitelist, options, allowedOrigins) => {
	const { trustedProxies, allowedOrigins: origins, allowedIpOrigin } = options && !Array.isArray(options) ? options : { trustedProxies: options, allowedOrigins };
	return (req, res, next) => {
		const reason = accessDenialReason(req, whitelist, trustedProxies, origins, allowedIpOrigin);
		if (!reason) return next();

		Log.warn(`${reason} to access the mirror`);
		res.status(403).send("This device is not allowed to access your mirror. <br> Please check your config.js or config.js.sample to change this.");
	};
};

/**
 * Creates a Socket.IO `allowRequest` handler enforcing the same rules as the HTTP middleware.
 * @param {string[]} whitelist - Array of allowed IP addresses or CIDR ranges
 * @param {string[]|{trustedProxies?: string[], allowedOrigins?: Set<string>}} [options] - Trusted proxies or access options
 * @param {Set<string>} [allowedOrigins] - Origins derived from the server configuration
 * @returns {(req: object, callback: (err: string | null, success: boolean) => void) => void} Socket.IO allowRequest handler
 */
const socketIpAccessControl = (whitelist, options, allowedOrigins) => {
	const { trustedProxies, allowedOrigins: origins, allowedIpOrigin } = options && !Array.isArray(options) ? options : { trustedProxies: options, allowedOrigins };
	return (req, callback) => {
		const reason = accessDenialReason(req, whitelist, trustedProxies, origins, allowedIpOrigin);
		if (!reason) return callback(null, true);

		Log.warn(`${reason} to connect to the mirror socket`);
		callback("This device is not allowed to access your mirror.", false);
	};
};

export { ipAccessControl, socketIpAccessControl };
