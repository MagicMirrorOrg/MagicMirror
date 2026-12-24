Module.register("foreignModule", {
	getDom () {
		const wrapper = document.createElement("div");
		wrapper.textContent = "Loaded from the foreign modules directory";
		return wrapper;
	}
});
