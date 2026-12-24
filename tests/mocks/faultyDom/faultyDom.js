Module.register("faultyDom", {
	getDom () {
		throw new Error("Test error in getDom");
	}
});
