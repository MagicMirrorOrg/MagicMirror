import { describe, expect, it, vi } from "vitest";

import { ipAccessControl, socketIpAccessControl } from "../../../js/ip_access_control.mjs";

/**
 * Creates a minimal Express-like response mock used by the middleware tests.
 * @returns {{ status: ReturnType<typeof vi.fn>, send: ReturnType<typeof vi.fn> }} Mock response object.
 */
const createResponseMock = () => {
	const res = {};
	res.status = vi.fn().mockReturnValue(res);
	res.send = vi.fn().mockReturnValue(res);
	return res;
};

describe("ip_access_control", () => {
	describe("ipAccessControl", () => {
		it("ignores X-Forwarded-For by default, even when direct peer is loopback", () => {
			const middleware = ipAccessControl(["203.0.113.10"]);
			const req = {
				socket: { remoteAddress: "127.0.0.1" },
				headers: { "x-forwarded-for": "203.0.113.10, 10.0.0.2" }
			};
			const res = createResponseMock();
			const next = vi.fn();

			middleware(req, res, next);

			expect(next).not.toHaveBeenCalled();
			expect(res.status).toHaveBeenCalledWith(403);
		});

		it("resolves the real client IP through a configured trusted proxy", () => {
			const middleware = ipAccessControl(["203.0.113.10"], ["127.0.0.1"]);
			const req = {
				socket: { remoteAddress: "127.0.0.1" },
				headers: { "x-forwarded-for": "203.0.113.10" }
			};
			const res = createResponseMock();
			const next = vi.fn();

			middleware(req, res, next);

			expect(next).toHaveBeenCalledOnce();
			expect(res.status).not.toHaveBeenCalled();
		});

		it("resolves the client IP through multiple trusted proxies", () => {
			const middleware = ipAccessControl(["203.0.113.10"], ["127.0.0.1", "10.0.0.1"]);
			const req = {
				socket: { remoteAddress: "127.0.0.1" },
				headers: { "x-forwarded-for": "203.0.113.10, 10.0.0.1" }
			};
			const res = createResponseMock();
			const next = vi.fn();

			middleware(req, res, next);

			expect(next).toHaveBeenCalledOnce();
			expect(res.status).not.toHaveBeenCalled();
		});

		it("does not let a spoofed leftmost X-Forwarded-For entry pass the whitelist", () => {
			const middleware = ipAccessControl(["127.0.0.1"], ["127.0.0.1"]);
			const req = {
				socket: { remoteAddress: "127.0.0.1" },
				// The attacker sends a spoofed loopback IP; the trusted proxy appends the real peer it saw.
				headers: { "x-forwarded-for": "127.0.0.1, 203.0.113.9" }
			};
			const res = createResponseMock();
			const next = vi.fn();

			middleware(req, res, next);

			expect(next).not.toHaveBeenCalled();
			expect(res.status).toHaveBeenCalledWith(403);
		});

		it("ignores X-Forwarded-For when direct peer is not a trusted proxy", () => {
			const middleware = ipAccessControl(["203.0.113.10"], ["127.0.0.1"]);
			const req = {
				socket: { remoteAddress: "198.51.100.7" },
				headers: { "x-forwarded-for": "203.0.113.10" }
			};
			const res = createResponseMock();
			const next = vi.fn();

			middleware(req, res, next);

			expect(next).not.toHaveBeenCalled();
			expect(res.status).toHaveBeenCalledWith(403);
		});

		it("falls back to the direct peer IP when a trusted proxy sends no X-Forwarded-For", () => {
			const middleware = ipAccessControl(["127.0.0.1"], ["127.0.0.1"]);
			const req = {
				socket: { remoteAddress: "127.0.0.1" },
				headers: {}
			};
			const res = createResponseMock();
			const next = vi.fn();

			middleware(req, res, next);

			expect(next).toHaveBeenCalledOnce();
			expect(res.status).not.toHaveBeenCalled();
		});

		it("rejects a request when a trusted proxy sends an empty X-Forwarded-For header", () => {
			const middleware = ipAccessControl(["127.0.0.1"], ["127.0.0.1"]);
			const req = {
				socket: { remoteAddress: "127.0.0.1" },
				headers: { "x-forwarded-for": "   " }
			};
			const res = createResponseMock();
			const next = vi.fn();

			middleware(req, res, next);

			expect(next).not.toHaveBeenCalled();
			expect(res.status).toHaveBeenCalledWith(403);
		});

		it("rejects a request when the whole X-Forwarded-For chain is trusted proxies", () => {
			const middleware = ipAccessControl(["127.0.0.1"], ["127.0.0.1", "10.0.0.1"]);
			const req = {
				socket: { remoteAddress: "127.0.0.1" },
				headers: { "x-forwarded-for": "10.0.0.1" }
			};
			const res = createResponseMock();
			const next = vi.fn();

			middleware(req, res, next);

			expect(next).not.toHaveBeenCalled();
			expect(res.status).toHaveBeenCalledWith(403);
		});

		it.each([
			["when the IP matches", ["203.0.113.10"], "203.0.113.10"],
			["with an empty whitelist", [], "198.51.100.7"]
		])("rejects a rebound origin %s", (name, whitelist, remoteAddress) => {
			const middleware = ipAccessControl(whitelist, { allowedOrigins: new Set(["http://localhost:8080"]) });
			const req = {
				socket: { remoteAddress },
				headers: { host: "rebind.attacker.example:8080", origin: "http://rebind.attacker.example:8080" }
			};
			const res = createResponseMock();
			const next = vi.fn();

			middleware(req, res, next);

			expect(next).not.toHaveBeenCalled();
			expect(res.status).toHaveBeenCalledWith(403);
		});

		it("rejects origin-bearing requests without an allowlist", () => {
			const middleware = ipAccessControl([]);
			const req = {
				socket: { remoteAddress: "127.0.0.1" },
				headers: { host: "localhost:8080", origin: "http://localhost:8080" }
			};
			const res = createResponseMock();
			const next = vi.fn();

			middleware(req, res, next);

			expect(next).not.toHaveBeenCalled();
			expect(res.status).toHaveBeenCalledWith(403);
		});

		it("rejects an untrusted host without an Origin header", () => {
			const middleware = ipAccessControl([], { allowedOrigins: new Set(["http://localhost:8080"]) });
			const req = { socket: { remoteAddress: "127.0.0.1" }, headers: { host: "rebind.attacker.example:8080" } };
			const res = createResponseMock();
			const next = vi.fn();

			middleware(req, res, next);

			expect(next).not.toHaveBeenCalled();
			expect(res.status).toHaveBeenCalledWith(403);
		});

		it("rejects a foreign IP origin for wildcard bindings", () => {
			const middleware = ipAccessControl([], {
				allowedOrigins: new Set(["http://localhost:8080", "http://192.168.1.20:8080"]),
				allowedIpOrigin: { protocol: "http:", port: "8080" }
			});
			const req = { socket: { remoteAddress: "127.0.0.1" }, headers: { host: "192.168.1.20:8080", origin: "http://203.0.113.1:8080" } };
			const res = createResponseMock();
			const next = vi.fn();

			middleware(req, res, next);

			expect(next).not.toHaveBeenCalled();
			expect(res.status).toHaveBeenCalledWith(403);
		});

		it("allows IP-literal origins for wildcard bindings", () => {
			const middleware = ipAccessControl([], {
				allowedOrigins: new Set(["http://localhost:8080"]),
				allowedIpOrigin: { protocol: "http:", port: "8080" }
			});
			const req = {
				socket: { remoteAddress: "192.168.1.21", localAddress: "192.168.1.20" },
				headers: { host: "192.168.1.20:8080", origin: "http://192.168.1.20:8080" }
			};
			const res = createResponseMock();
			const next = vi.fn();

			middleware(req, res, next);

			expect(next).toHaveBeenCalledOnce();
			expect(res.status).not.toHaveBeenCalled();
		});

		it.each([
			["another protocol", "https://192.168.1.20:8080"],
			["another port", "http://192.168.1.20:9090"],
			["a domain name", "http://mirror.example:8080"]
		])("rejects IP-literal access with %s", (description, origin) => {
			const middleware = ipAccessControl([], {
				allowedOrigins: new Set(["http://localhost:8080"]),
				allowedIpOrigin: { protocol: "http:", port: "8080" }
			});
			const req = { socket: { remoteAddress: "192.168.1.21", localAddress: "192.168.1.20" }, headers: { host: "192.168.1.20:8080", origin } };
			const res = createResponseMock();
			const next = vi.fn();

			middleware(req, res, next);

			expect(next).not.toHaveBeenCalled();
			expect(res.status).toHaveBeenCalledWith(403);
		});

		it("allows explicitly configured origins", () => {
			const middleware = ipAccessControl([], { allowedOrigins: new Set(["https://mirror.example"]) });
			const req = {
				socket: { remoteAddress: "203.0.113.10" },
				headers: { host: "mirror.example", origin: "https://mirror.example" }
			};
			const res = createResponseMock();
			const next = vi.fn();

			middleware(req, res, next);

			expect(next).toHaveBeenCalledOnce();
			expect(res.status).not.toHaveBeenCalled();
		});

		it.each([
			["IPv4-mapped IPv6", "::ffff:192.168.1.20", "192.168.1.20:8080"],
			["IPv6", "2001:db8::1", "[2001:db8::1]:8080"]
		])("allows the local %s address without an Origin header", (description, localAddress, host) => {
			const middleware = ipAccessControl([], {
				allowedOrigins: new Set(["http://localhost:8080"]),
				allowedIpOrigin: { protocol: "http:", port: "8080" }
			});
			const req = { socket: { remoteAddress: "127.0.0.1", localAddress }, headers: { host } };
			const res = createResponseMock();
			const next = vi.fn();

			middleware(req, res, next);

			expect(next).toHaveBeenCalledOnce();
		});

		it.each(["", "evil.example:8080", "localhost:9090", "localhost:8080@evil.example", "localhost:8080/path"])("rejects an invalid or untrusted host %s", (host) => {
			const middleware = ipAccessControl([], { allowedOrigins: new Set(["http://localhost:8080"]) });
			const res = createResponseMock();
			const next = vi.fn();

			middleware({ headers: { host } }, res, next);

			expect(next).not.toHaveBeenCalled();
			expect(res.status).toHaveBeenCalledWith(403);
		});
	});

	describe("socketIpAccessControl", () => {
		it("accepts socket handshake using the resolved client IP through a configured trusted proxy", () => {
			const allowRequest = socketIpAccessControl(["203.0.113.10"], {
				trustedProxies: ["::1"],
				allowedOrigins: new Set(["http://localhost:8080"])
			});
			const req = {
				socket: { remoteAddress: "::1" },
				headers: { host: "localhost:8080", "x-forwarded-for": "203.0.113.10", origin: "http://localhost:8080" }
			};
			const callback = vi.fn();

			allowRequest(req, callback);

			expect(callback).toHaveBeenCalledWith(null, true);
		});

		it("rejects socket handshake using X-Forwarded-For when no trusted proxy is configured", () => {
			const allowRequest = socketIpAccessControl(["203.0.113.10"]);
			const req = {
				socket: { remoteAddress: "::1" },
				headers: { host: "localhost:8080", "x-forwarded-for": "203.0.113.10, 10.0.0.2", origin: "http://localhost:8080" }
			};
			const callback = vi.fn();

			allowRequest(req, callback);

			expect(callback).toHaveBeenCalledWith("This device is not allowed to access your mirror.", false);
		});

		it("rejects socket handshake when only forwarded IP matches whitelist", () => {
			const allowRequest = socketIpAccessControl(["203.0.113.10"], ["127.0.0.1"]);
			const req = {
				socket: { remoteAddress: "198.51.100.7" },
				headers: { host: "localhost:8080", "x-forwarded-for": "203.0.113.10", origin: "http://localhost:8080" }
			};
			const callback = vi.fn();

			allowRequest(req, callback);

			expect(callback).toHaveBeenCalledWith("This device is not allowed to access your mirror.", false);
		});

		it("rejects a rebound origin even when the IP matches", () => {
			const allowRequest = socketIpAccessControl(["203.0.113.10"], { allowedOrigins: new Set(["http://localhost:8080"]) });
			const req = {
				socket: { remoteAddress: "203.0.113.10" },
				headers: { host: "rebind.attacker.example:8080", origin: "http://rebind.attacker.example:8080" }
			};
			const callback = vi.fn();

			allowRequest(req, callback);

			expect(callback).toHaveBeenCalledWith("This device is not allowed to access your mirror.", false);
		});

		it.each([
			[{ host: "rebind.attacker.example:8080" }],
			[{ host: "localhost:8080", origin: "http://203.0.113.1:8080" }]
		])("rejects an untrusted host or IP origin in a socket handshake", (headers) => {
			const allowRequest = socketIpAccessControl([], {
				allowedOrigins: new Set(["http://localhost:8080"]),
				allowedIpOrigin: { protocol: "http:", port: "8080" }
			});
			const req = { socket: { remoteAddress: "127.0.0.1", localAddress: "192.168.1.20" }, headers };
			const callback = vi.fn();

			allowRequest(req, callback);

			expect(callback).toHaveBeenCalledWith("This device is not allowed to access your mirror.", false);
		});
	});
});
