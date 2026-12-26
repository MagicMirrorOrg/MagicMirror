import zlib from "node:zlib";
import NodeHelper from "node_helper";
import Log from "logger";
import { getConfiguredModuleEntries } from "../../js/module_config.mjs";
import { CalendarFetcher } from "./calendarfetcher.js";

const DEFAULT_CALENDAR = { url: "https://ics.calendarlabs.com/76/mm3137/US_Holidays.ics" };

export default NodeHelper.create({
	// Override start method.
	start () {
		Log.log(`Starting node helper for: ${this.name}`);
		this.calendars = new Map();
	},

	/**
	 * Groups server-side calendars by normalized URL within each module instance.
	 * @returns {{ calendarId: string, calendar: object, config: object, url: string, aliases: string[] }[]} Configured sources.
	 */
	getConfiguredCalendars () {
		const sources = new Map();
		for (const { entryId, moduleIndex, entry, config } of getConfiguredModuleEntries(this.name, "calendars", [DEFAULT_CALENDAR])) {
			const url = typeof entry?.url === "string" ? entry.url.replace("webcal://", "http://") : "";
			const sourceKey = `${moduleIndex}:${url}`;
			const source = sources.get(sourceKey);
			if (source) source.aliases.push(entryId);
			else sources.set(sourceKey, { calendarId: entryId, calendar: entry, config, url, aliases: [] });
		}
		return [...sources.values()];
	},

	// Override socketNotificationReceived method.
	socketNotificationReceived (notification, payload) {
		if (notification === "GET_CALENDARS") {
			for (const source of this.getConfiguredCalendars()) {
				const { calendarId } = source;
				const state = this.calendars.get(calendarId);
				if (!state) {
					this.createFetcher(source);
					continue;
				}
				if (state.errorType) this.sendSocketNotification("CALENDAR_ERROR", { calendarId, error_type: state.errorType });
				else if (state.snapshot) this.sendSocketNotification("CALENDAR_EVENTS", state.snapshot);
				if (!state.refreshing && state.fetcher.shouldRefetch()) {
					state.refreshing = true;
					state.fetcher.fetchCalendar();
				}
			}
		} else if (notification === "FETCH_CALENDAR" && typeof payload === "string") {
			const state = this.calendars.get(payload) || [...this.calendars.values()].find(({ aliases }) => aliases.includes(payload));
			if (!state) {
				Log.error(`No fetcher exists for calendar ${payload}`);
				this.sendSocketNotification("CALENDAR_ERROR", { calendarId: payload, error_type: "MODULE_ERROR_UNSPECIFIED" });
				return;
			}
			state.fetcher.fetchCalendar();
		}
	},

	/**
	 * Creates a fetcher for a configured calendar if it does not exist yet.
	 * @param {{ calendar: object, config: object, calendarId: string, url: string, aliases: string[] }} source Configured calendar source.
	 */
	createFetcher ({ calendar, config, calendarId, url, aliases }) {
		try {
			new URL(url);
		} catch (error) {
			Log.error("Malformed calendar url for ", calendarId, error);
			this.sendSocketNotification("CALENDAR_ERROR", { calendarId, error_type: "MODULE_ERROR_MALFORMED_URL" });
			return;
		}

		const configuredFetchInterval = calendar.fetchInterval || config.fetchInterval || 60 * 60 * 1000;
		const fetchInterval = Math.max(configuredFetchInterval, 60000);
		const auth = calendar.user && calendar.pass ? { user: calendar.user, pass: calendar.pass } : calendar.auth;
		if (configuredFetchInterval < 60000) {
			Log.warn(`fetchInterval for calendar ${calendarId} was corrected to 60000`);
		}
		Log.log(`Create new calendarfetcher for ${calendarId} - Interval: ${fetchInterval}`);
		const fetcher = new CalendarFetcher(
			url,
			fetchInterval,
			calendar.excludedEvents || config.excludedEvents || [],
			calendar.maximumEntries || config.maximumEntries || 10,
			calendar.maximumNumberOfDays || config.maximumNumberOfDays || 365,
			auth,
			calendar.broadcastPastEvents || config.broadcastPastEvents || false,
			calendar.selfSignedCert || config.selfSignedCert || false,
			calendar.hideEventsDeclinedBy || config.hideEventsDeclinedBy || []
		);
		const state = { fetcher, aliases, snapshot: null, errorType: null, refreshing: true };
		fetcher.onReceive(() => {
			const { events } = fetcher;
			const checksum = zlib.crc32(Buffer.from(JSON.stringify(events), "utf8"));
			state.snapshot = { calendarId, events, checksum };
			state.errorType = null;
			state.refreshing = false;
			this.sendSocketNotification("CALENDAR_EVENTS", state.snapshot);
		});
		fetcher.onError((fetcherWithError, errorInfo) => {
			Log.error(`Calendar Error. Could not fetch calendar ${calendarId}: `, errorInfo.translationKey);
			if (fetcherWithError.isTransientError(errorInfo)) return;
			state.errorType = errorInfo.translationKey;
			state.refreshing = false;
			this.sendSocketNotification("CALENDAR_ERROR", { calendarId, error_type: state.errorType });
		});
		this.calendars.set(calendarId, state);
		fetcher.fetchCalendar();
	}
});
