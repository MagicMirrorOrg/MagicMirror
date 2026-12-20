const http = require("node:http");
const { networkInterfaces } = require("node:os");
const { chromium } = require("playwright");
const helpers = require("./helpers/global-setup");

const lanAddress = Object.values(networkInterfaces()).flat().find((entry) => entry?.family === "IPv4" && !entry.internal)?.address;

const requestWithHost = (port, path, host) => new Promise((resolve, reject) => {
	http.get({ hostname: "localhost", port, path, headers: { host } }, (response) => {
		response.resume();
		resolve(response.statusCode);
	}).on("error", reject);
});

describe("ipWhitelist directive configuration", () => {
	describe("When IP is not in whitelist", () => {
		beforeAll(async () => {
			await helpers.startApplication("tests/configs/noIpWhiteList.js");
		});

		afterAll(async () => {
			await helpers.stopApplication();
		});

		it("should reject request with 403 (Forbidden)", async () => {
			const port = global.testPort || 8080;
			const res = await fetch(`http://localhost:${port}`);
			expect(res.status).toBe(403);
		});

		it("should also reject Socket.IO handshake with 403 (Forbidden) — not just HTTP routes", async () => {
			const port = global.testPort || 8080;
			const res = await fetch(`http://localhost:${port}/socket.io/?EIO=4&transport=polling`);
			expect(res.status).toBe(403);
		});
	});

	describe("When whitelist is empty (allow all IPs)", () => {
		beforeAll(async () => {
			await helpers.startApplication("tests/configs/empty_ipWhiteList.js");
		});

		afterAll(async () => {
			await helpers.stopApplication();
		});

		it("should allow request with 200 (OK)", async () => {
			const port = global.testPort || 8080;
			const res = await fetch(`http://localhost:${port}`);
			expect(res.status).toBe(200);
		});

		it("should allow IP-literal origins for wildcard bindings", async () => {
			const port = global.testPort || 8080;
			const res = await fetch(`http://127.0.0.1:${port}`, { headers: { Origin: `http://127.0.0.1:${port}` } });
			expect(res.status).toBe(200);
		});

		it.skipIf(!lanAddress)("should allow the actual LAN address for wildcard bindings", async () => {
			const port = global.testPort || 8080;
			const origin = `http://${lanAddress}:${port}`;
			const res = await fetch(origin, { headers: { Origin: origin } });
			expect(res.status).toBe(200);
		});

		it("should reject foreign IP origins", async () => {
			const port = global.testPort || 8080;
			const res = await fetch(`http://localhost:${port}`, { headers: { Origin: `http://203.0.113.1:${port}` } });
			expect(res.status).toBe(403);
		});

		it("should reject a rebound host without an Origin header", async () => {
			const port = global.testPort || 8080;
			const status = await requestWithHost(port, "/config", `rebind.attacker.example:${port}`);
			expect(status).toBe(403);
		});

		it("should reject a browser GET after a hostname is rebound", async () => {
			const port = global.testPort || 8080;
			const url = `http://rebind.attacker.test:${port}/`;
			const browser = await chromium.launch({
				headless: true,
				args: ["--no-sandbox", "--no-proxy-server", "--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests", "--host-resolver-rules=MAP rebind.attacker.test 127.0.0.1"]
			});
			try {
				const page = await browser.newPage();
				await page.route(url, (route) => route.fulfill({ contentType: "text/html", body: "<html></html>" }));
				await page.goto(url);
				await page.unroute(url);
				let origin;
				let failure;
				page.on("request", (request) => {
					if (request.url() === `${url}config`) origin = request.headers().origin;
				});
				page.on("requestfailed", (request) => {
					if (request.url() === `${url}config`) failure = request.failure()?.errorText;
				});
				const status = await page.evaluate(async () => {
					try {
						return (await fetch("/config")).status;
					} catch {
						return null;
					}
				});

				expect(origin).toBeUndefined();
				expect({ status, failure }).toEqual({ status: 403, failure: undefined });
			} finally {
				await browser.close();
			}
		});

		it("should reject external IP hosts with wildcard binding", async () => {
			const port = global.testPort || 8080;
			const ip = "192.0.2.1";

			const res = await fetch(`http://0.0.0.0:${port}`, {
				headers: {
					Host: `${ip}:${port}`,
					Origin: `http://${ip}:${port}`
				}
			});

			expect(res.status).toBe(403);
		});

		it("should reject mismatched IP origins with wildcard binding", async () => {
			const port = global.testPort || 8080;
			const hostIp = "192.0.2.1";

			const res = await fetch(`http://0.0.0.0:${port}`, {
				headers: {
					Host: `${hostIp}:${port}`,
					Origin: `http://203.0.113.1:${port}`
				}
			});

			expect(res.status).toBe(403);
		});

		// Tests HTTP header validation by simulating Docker port mapping without
		// actually requiring a second host port to be opened.
		it("should allow external IP hosts with a different port under wildcard binding", async () => {
			const http = await import("node:http");
			const port = global.testPort || 8080;
			const externalPort = 9090;
			const ip = "192.0.2.1";

			const res = await new Promise((resolve, reject) => {
				const req = http.request({
					hostname: "0.0.0.0",
					port,
					path: "/",
					method: "GET",
					headers: {
						Host: `${ip}:${externalPort}`,
						Origin: `http://${ip}:${externalPort}`
					}
				}, resolve);

				req.on("error", reject);
				req.end();
			});

			expect(res.statusCode).toBe(200);
		});

		it("should allow only trusted IP origins to open browser WebSockets", async () => {
			const port = global.testPort || 8080;
			const browser = await chromium.launch({
				headless: true,
				args: ["--no-sandbox", "--no-proxy-server", "--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests"]
			});
			try {
				const page = await browser.newPage();
				for (const [address, allowed] of [["127.0.0.1", true], ["127.0.0.2", false]]) {
					const url = `http://${address}:${port}/`;
					await page.route(url, (route) => route.fulfill({ contentType: "text/html", body: "<html></html>" }));
					await page.goto(url);
					await page.unroute(url);
					const opened = await page.evaluate((serverPort) => new Promise((resolve) => {
						const socket = new WebSocket(`ws://127.0.0.1:${serverPort}/socket.io/?EIO=4&transport=websocket`);
						socket.onopen = () => {
							socket.close();
							resolve(true);
						};
						socket.onerror = () => resolve(false);
					}), port);

					expect(opened).toBe(allowed);
				}
			} finally {
				await browser.close();
			}
		});

		it("should reject rebound origins", async () => {
			const port = global.testPort || 8080;
			const res = await fetch(`http://localhost:${port}`, { headers: { Origin: `http://rebind.attacker.example:${port}` } });
			expect(res.status).toBe(403);
		});

		it("should allow explicitly configured proxy origins", async () => {
			const port = global.testPort || 8080;
			const res = await fetch(`http://localhost:${port}`, { headers: { Origin: "https://mirror.example" } });
			expect(res.status).toBe(200);
		});

		it("should allow an explicitly configured proxy host", async () => {
			const port = global.testPort || 8080;
			const status = await requestWithHost(port, "/version", "mirror.example");
			expect(status).toBe(200);
		});

		it("should also allow Socket.IO handshake with 200 (OK) — not just HTTP routes", async () => {
			const port = global.testPort || 8080;
			const res = await fetch(`http://localhost:${port}/socket.io/?EIO=4&transport=polling`);
			expect(res.status).toBe(200);
		});

		it("should reject rebound Socket.IO handshakes", async () => {
			const port = global.testPort || 8080;
			const res = await fetch(`http://localhost:${port}/socket.io/?EIO=4&transport=polling`, { headers: { Origin: `http://rebind.attacker.example:${port}` } });
			expect(res.status).toBe(403);
		});

		it("should reject a rebound Socket.IO host without an Origin header", async () => {
			const port = global.testPort || 8080;
			const status = await requestWithHost(port, "/socket.io/?EIO=4&transport=polling", `rebind.attacker.example:${port}`);
			expect(status).toBe(403);
		});
	});
});
