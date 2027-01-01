const config = {
	address: "0.0.0.0",
	ipWhitelist: [],
	modules: [
		{
			module: "clock",
			position: "top_left"
		},
		{
			module: "weather",
			position: "bottom_bar",
			config: {
				lat: 48.14,
				lon: 11.58,
				apiBase: "${WEATHER_TEST_API_BASE}",
				apiVersion: "2.5",
				weatherEndpoint: "/weather",
				apiKey: "${SECRET_WEATHER_E2E}"
			}
		},
		{
			module: "weather",
			position: "bottom_bar",
			config: {
				lat: 51.5,
				lon: -0.1,
				apiBase: "${WEATHER_TEST_API_BASE}",
				apiVersion: "2.5",
				weatherEndpoint: "/weather",
				apiKey: "${SECRET_WEATHER_E2E_SECOND}"
			}
		}
	]
};

if (typeof module !== "undefined") {
	module.exports = config;
}
