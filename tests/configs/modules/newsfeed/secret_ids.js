const config = {
	address: "0.0.0.0",
	ipWhitelist: [],
	modules: [
		{ module: "clock", position: "invalid_position" },
		{ module: "clock", disabled: true },
		{
			module: "newsfeed",
			position: "top_bar",
			config: { feeds: [{ title: "First feed", url: "${SECRET_NEWSFEED_URL}" }] }
		},
		{
			module: "newsfeed",
			position: "bottom_bar",
			config: { feeds: [{ title: "Second feed", url: "http://localhost:8080/tests/mocks/newsfeed_test.xml?key=${SECRET_NEWSFEED_TOKEN}" }] }
		}
	]
};

if (typeof module !== "undefined") {
	module.exports = config;
}
