const config = {
	modules: [
		{
			module: "calendar",
			position: "bottom_bar",
			config: {
				coloredText: true,
				coloredBackground: true,
				coloredBorder: true,
				customEvents: [{ keyword: "CustomEvent", color: "rgb(255, 0, 0)" }],
				forceUseCurrentTime: true,
				calendars: [
					{
						maximumEntries: 10,
						pastDaysCount: 5,
						broadcastPastEvents: true,
						maximumNumberOfDays: 10000,
						color: "rgb(0, 255, 0)",
						bgColor: "rgb(0, 0, 255)",
						url: "http://localhost:8080/tests/mocks/calendar_test_icons.ics"
					}
				]
			}
		}
	]
};

module.exports = config;
