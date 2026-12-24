const config = {
	address: "0.0.0.0",
	ipWhitelist: [],
	foreignModulesDir: "tests/mocks",
	modules: ["faultyNotification", "faultyDom", "faultyStyles", "notificationList"].map((name) => ({ module: name, position: "middle_center" }))
};

/*************** DO NOT EDIT THE LINE BELOW ***************/
if (typeof module !== "undefined") {
	module.exports = config;
}
