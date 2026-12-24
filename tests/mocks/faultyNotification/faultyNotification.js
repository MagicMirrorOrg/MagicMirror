Module.register("faultyNotification", {
	notificationReceived () {
		throw new Error("Test error in notificationReceived");
	},

	getDom () {
		return document.createElement("div");
	}
});
