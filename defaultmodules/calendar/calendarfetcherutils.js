/**
 * @external Moment
 */
import moment from "moment-timezone";
import ical from "node-ical";

import Log from "logger";

const CalendarFetcherUtils = {

	/**
	 * Determine based on the title of an event if it should be excluded from the list of events
	 * @param {object} config the global config
	 * @param {string} title the title of the event
	 * @returns {object} excluded: true if the event should be excluded, false otherwise
	 * until: the date until the event should be excluded.
	 */
	shouldEventBeExcluded (config, title) {
		for (const filterConfig of config.excludedEvents) {
			const match = CalendarFetcherUtils.checkEventAgainstFilter(title, filterConfig);
			if (match) {
				return {
					excluded: !match.until,
					until: match.until
				};
			}
		}

		return {
			excluded: false,
			until: null
		};
	},

	/**
	 * Determine whether one of the given attendees has declined the event (PARTSTAT=DECLINED).
	 * @param {object} event The event (or recurrence instance) from node-ical.
	 * @param {string|string[]} addresses Attendee email address(es) to check, compared case-insensitively.
	 * @returns {boolean} True if any of the addresses is an attendee who declined the event.
	 */
	isDeclinedBy (event, addresses) {
		const wanted = [].concat(addresses || []).map((address) => String(address).trim().toLowerCase()).filter(Boolean);
		if (wanted.length === 0 || !event.attendee) {
			return false;
		}

		return [].concat(event.attendee).some((attendee) => {
			if (!attendee || typeof attendee !== "object" || !attendee.params) {
				return false;
			}
			if (String(attendee.params.PARTSTAT).toUpperCase() !== "DECLINED") {
				return false;
			}
			const emails = [attendee.val, attendee.params.EMAIL]
				.filter((value) => typeof value === "string")
				.map((value) => value.replace(/^mailto:/i, "").trim().toLowerCase());
			return emails.some((email) => wanted.includes(email));
		});
	},

	/**
	 * Get local timezone.
	 * This method makes it easier to test if different timezones cause problems by changing this implementation.
	 * @returns {string} timezone
	 */
	getLocalTimezone () {
		return moment.tz.guess();
	},

	/**
	 * Calculate the time window of events to keep, as [start, end].
	 * Without includePastEvents the window starts now; otherwise it also
	 * reaches maximumNumberOfDays into the past.
	 * @param {object} config Needs includePastEvents (boolean) and maximumNumberOfDays (number).
	 * @returns {[Date, Date]} The start and end of the window.
	 */
	calculateFilterWindow (config) {
		const today = moment().startOf("day");
		const start = config.includePastEvents
			? today.clone().subtract(config.maximumNumberOfDays, "days").toDate()
			: new Date();
		const end = today.clone().add(config.maximumNumberOfDays, "days").toDate();
		return [start, end];
	},

	/**
	 * Drop ICS data outside the configured time window before it is parsed,
	 * so that node-ical only has to process events we might actually show.
	 * @param {string} rawICS The raw ICS text.
	 * @param {object} config Needs includePastEvents (boolean) and maximumNumberOfDays (number).
	 * @returns {Promise<string>} The filtered ICS text.
	 */
	async preFilterICS (rawICS, config) {
		// ics-filter is ESM-only, so we import it dynamically from this CommonJS file.
		const { icsFilter } = await import("ics-filter");
		const [start, end] = CalendarFetcherUtils.calculateFilterWindow(config);
		return icsFilter(rawICS, start, end);
	},

	/**
	 * Filter the events from ical according to the given config
	 * @param {object} data the calendar data from ical
	 * @param {object} config The configuration object
	 * @returns {object[]} the filtered events
	 */
	filterEvents (data, config) {
		const newEvents = [];

		Log.debug(`There are ${Object.entries(data).length} calendar entries.`);

		const now = moment();
		const pastLocalMoment = config.includePastEvents ? now.clone().startOf("day").subtract(config.maximumNumberOfDays, "days") : now;
		const futureLocalMoment
			= now
				.clone()
				.startOf("day")
				.add(config.maximumNumberOfDays, "days")
				// Subtract 1 second so that events that start on the middle of the night will not repeat.
				.subtract(1, "seconds");

		Object.values(data).forEach((event) => {
			if (event.type !== "VEVENT") {
				return;
			}

			const title = CalendarFetcherUtils.getTitleFromEvent(event);
			Log.debug(`title: ${title}`);

			Log.debug(`Event: ${title} | start: ${event.start} | end: ${event.end} | recurring: ${!!event.rrule}`);

			const location = CalendarFetcherUtils.unwrapParameterValue(event.location) || false;
			const geo = event.geo || false;
			const description = CalendarFetcherUtils.unwrapParameterValue(event.description) || false;

			let instances;
			try {
				instances = CalendarFetcherUtils.expandRecurringEvent(event, pastLocalMoment, futureLocalMoment);
			} catch (error) {
				Log.error(`Could not expand event "${title}": ${error.message}`);
				return;
			}

			for (const instance of instances) {
				const { event: instanceEvent, startMoment, endMoment, hasDuration, isRecurring, isFullDay } = instance;

				// Filter logic
				if (endMoment.isBefore(pastLocalMoment) || startMoment.isAfter(futureLocalMoment)) {
					continue;
				}

				const instanceTitle = CalendarFetcherUtils.getTitleFromEvent(instanceEvent);

				// Checked per instance, because a single occurrence can have its own title.
				const { excluded, until: eventFilterUntil } = CalendarFetcherUtils.shouldEventBeExcluded(config, instanceTitle);
				if (excluded || CalendarFetcherUtils.timeFilterApplies(now, endMoment, eventFilterUntil)) {
					continue;
				}

				// Checked per instance, because a single occurrence can be declined on its own.
				if (CalendarFetcherUtils.isDeclinedBy(instanceEvent, config.hideEventsDeclinedBy)) {
					continue;
				}

				Log.debug(`saving event: ${instanceTitle}, start: ${startMoment.toDate()}, end: ${endMoment.toDate()}`);
				newEvents.push({
					title: instanceTitle,
					startDate: startMoment.format("x"),
					endDate: endMoment.format("x"),
					hasDuration,
					fullDayEvent: isFullDay,
					recurringEvent: isRecurring,
					class: event.class,
					firstYear: event.start.getFullYear(),
					location: CalendarFetcherUtils.unwrapParameterValue(instanceEvent.location) || location,
					geo: instanceEvent.geo || geo,
					description: CalendarFetcherUtils.unwrapParameterValue(instanceEvent.description) || description
				});
			}
		});

		newEvents.sort((a, b) => {
			return a.startDate - b.startDate;
		});

		return newEvents;
	},

	/**
	 * Gets the title from the event.
	 * @param {object} event The event object to check.
	 * @returns {string} The title of the event, or "Event" if no title is found.
	 */
	getTitleFromEvent (event) {
		return CalendarFetcherUtils.unwrapParameterValue(event.summary || event.description) || "Event";
	},

	/**
	 * Extracts the string value from a node-ical ParameterValue object ({val, params})
	 * or returns the value as-is if it is already a plain string.
	 * This handles ICS properties with parameters, e.g. DESCRIPTION;LANGUAGE=de:Text.
	 * @param {string|object} value The raw value from node-ical
	 * @returns {string|object} The unwrapped string value, or the original value if not a ParameterValue
	 */
	unwrapParameterValue (value) {
		if (value && typeof value === "object" && typeof value.val !== "undefined") {
			return value.val;
		}
		return value;
	},

	/**
	 * Determines if the user defined time filter should apply
	 * @param {moment.Moment} now Date object using previously created object for consistency
	 * @param {moment.Moment} endDate Moment object representing the event end date
	 * @param {string} filter The time to subtract from the end date to determine if an event should be shown
	 * @returns {boolean} True if the event should be filtered out, false otherwise
	 */
	timeFilterApplies (now, endDate, filter) {
		if (filter) {
			const until = filter.split(" "),
				value = parseInt(until[0]),
				increment = until[1].slice(-1) === "s" ? until[1] : `${until[1]}s`, // Massage the data for moment js
				filterUntil = moment(endDate.format()).subtract(value, increment);

			return now.isBefore(filterUntil);
		}

		return false;
	},

	/**
	 * Determines if the user defined title filter should apply
	 * @param {string} title the title of the event
	 * @param {string} filter the string to look for, can be a regex also
	 * @param {boolean} useRegex true if a regex should be used, otherwise it just looks for the filter as a string
	 * @param {string} regexFlags flags that should be applied to the regex
	 * @returns {boolean} True if the title should be filtered out, false otherwise
	 */
	titleFilterApplies (title, filter, useRegex, regexFlags) {
		if (useRegex) {
			let regexFilter = filter;
			// Assume if leading slash, there is also trailing slash
			if (filter[0] === "/") {
				// Strip leading and trailing slashes
				regexFilter = filter.slice(1, -1);
			}
			return new RegExp(regexFilter, regexFlags).test(title);
		} else {
			return title.includes(filter);
		}
	},

	/**
	 * Detects yearly rules that restate DTSTART's day-of-month in BYMONTHDAY but omit BYMONTH,
	 * as exported by several calendar clients (typically for birthdays), e.g.
	 *
	 *   DTSTART;VALUE=DATE:20231002
	 *   RRULE:FREQ=YEARLY;WKST=MO;INTERVAL=1;BYMONTHDAY=2
	 *
	 * RFC 5545 makes BYMONTHDAY an *expanding* rule part for FREQ=YEARLY, so a conforming
	 * expander returns the 2nd of every month - the event shows up twelve times a year
	 * instead of once. The clients that emit this, and the web UIs that render it, all show
	 * it once a year on DTSTART's date, so we follow the author's evident intent.
	 *
	 * Detection reads rrule.origOptions, which carries only the parts the author actually
	 * wrote (not the defaults node-ical fills in), so a missing BYMONTH is unambiguous. It
	 * stays deliberately narrow, leaving rules that genuinely expand alone: BYMONTHDAY must
	 * hold exactly one value equal to DTSTART's day-of-month (merely restating DTSTART), and
	 * no other BYxxx part may shape the recurrence.
	 * @param {object} event The recurring event object
	 * @returns {boolean} True if the rule should be confined to DTSTART's month
	 */
	isYearlyRuleMissingByMonth (event) {
		const options = event.rrule?.origOptions;
		if (!options || options.freq !== "YEARLY") {
			return false;
		}

		const isSingleMonthDay = Array.isArray(options.byMonthDay) && options.byMonthDay.length === 1;
		// Any other BYxxx part means the rule shapes the recurrence on purpose.
		const hasShapingPart = Boolean(options.byMonth || options.byDay || options.byYearDay || options.byWeekNo || options.bySetPos);
		if (!isSingleMonthDay || hasShapingPart) {
			return false;
		}

		return options.byMonthDay[0] === event.start.getDate();
	},

	/**
	 * Expands a recurring event into individual event instances using node-ical.
	 * Handles RRULE expansion, EXDATE filtering, RECURRENCE-ID overrides, and ongoing events.
	 * @param {object} event The recurring event object
	 * @param {moment.Moment} pastLocalMoment The past date limit
	 * @param {moment.Moment} futureLocalMoment The future date limit
	 * @returns {object[]} Array of event instances with startMoment/endMoment in the local timezone
	 */
	expandRecurringEvent (event, pastLocalMoment, futureLocalMoment) {
		const localTimezone = CalendarFetcherUtils.getLocalTimezone();
		// Drop the eleven spurious months produced by a yearly rule that is missing BYMONTH.
		const confineToStartMonth = CalendarFetcherUtils.isYearlyRuleMissingByMonth(event);
		const startMonth = event.start.getMonth();

		return ical
			.expandRecurringEvent(event, {
				from: pastLocalMoment.toDate(),
				to: futureLocalMoment.toDate(),
				includeOverrides: true,
				excludeExdates: true,
				expandOngoing: true
			})
			.filter((inst) => !confineToStartMonth || inst.start.getMonth() === startMonth)
			.map((inst) => {
				let startMoment, endMoment;
				if (inst.isFullDay) {
					startMoment = moment.tz([inst.start.getFullYear(), inst.start.getMonth(), inst.start.getDate()], localTimezone);
					endMoment = moment.tz([inst.end.getFullYear(), inst.end.getMonth(), inst.end.getDate()], localTimezone);
				} else {
					startMoment = moment(inst.start).tz(localTimezone);
					endMoment = moment(inst.end).tz(localTimezone);
				}
				// Events without DTEND (e.g. reminders) get start === end from node-ical;
				// extend to end-of-day so they remain visible on the calendar.
				// showEndsOnlyWithDuration has to know that this 23:59 is not a real end.
				const hasDuration = startMoment.valueOf() !== endMoment.valueOf();
				if (!hasDuration) endMoment = endMoment.endOf("day");
				return { event: inst.event, startMoment, endMoment, hasDuration, isRecurring: inst.isRecurring, isFullDay: inst.isFullDay };
			});
	},

	/**
	 * Checks if an event title matches a specific filter configuration.
	 * @param {string} title The event title to check
	 * @param {string|object} filterConfig The filter configuration (string or object)
	 * @returns {object|null} Object with {until: string|null} if matched, null otherwise
	 */
	checkEventAgainstFilter (title, filterConfig) {
		let filter = filterConfig;
		let testTitle = title.toLowerCase();
		let until = null;
		let useRegex = false;
		let regexFlags = "g";

		if (filter instanceof Object) {
			if (typeof filter.until !== "undefined") {
				until = filter.until;
			}

			if (typeof filter.regex !== "undefined") {
				useRegex = filter.regex;
			}

			if (filter.caseSensitive) {
				filter = filter.filterBy;
				testTitle = title;
			} else if (useRegex) {
				filter = filter.filterBy;
				testTitle = title;
				regexFlags += "i";
			} else {
				filter = filter.filterBy.toLowerCase();
			}
		} else {
			filter = filter.toLowerCase();
		}

		if (CalendarFetcherUtils.titleFilterApplies(testTitle, filter, useRegex, regexFlags)) {
			return { until };
		}

		return null;
	}
};

export { CalendarFetcherUtils };
