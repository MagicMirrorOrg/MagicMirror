Module.register("faultyStyles", {
	// Missing return value
	getStyles () {},

	getDom () {
		return document.createElement("div");
	}
});
