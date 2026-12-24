const config = {
	address: "0.0.0.0",
	ipWhitelist: [],
	foreignModulesDir: "tests/foreign_modules",
	modules: [
		{
			module: "foreignModule",
			position: "middle_center"
		}
	]
};

/*************** DO NOT EDIT THE LINE BELOW ***************/
if (typeof module !== "undefined") {
	module.exports = config;
}
