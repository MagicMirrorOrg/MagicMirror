Module.register("notificationList", {
	start () {
		this.notifications = [];
	},

	notificationReceived (notification) {
		this.notifications.push(notification);
		if (notification === "DOM_OBJECTS_CREATED") {
			this.updateDom();
		}
	},

	getDom () {
		const wrapper = document.createElement("div");
		wrapper.textContent = this.notifications.join(" ");
		return wrapper;
	}
});
