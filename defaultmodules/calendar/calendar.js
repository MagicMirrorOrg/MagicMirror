/* global CalendarUtils */

Module.register("calendar", {
	// Define module defaults
	defaults: {
		maximumEntries: 10, // Total Maximum Entries
		maximumNumberOfDays: 365,
		limitDays: 0, // Limit the number of days shown, 0 = no limit
		pastDaysCount: 0,
		displaySymbol: true,
		defaultSymbol: "calendar-days", // Fontawesome Symbol see https://fontawesome.com/search?ic=free&o=r
		defaultSymbolClassName: "fas fa-fw fa-",
		showLocation: false,
		displayRepeatingCountTitle: false,
		defaultRepeatingCountTitle: "",
		maxTitleLength: 25,
		maxLocationTitleLength: 25,
		wrapEvents: false, // Wrap events to multiple lines breaking at maxTitleLength
		wrapLocationEvents: false,
		maxTitleLines: 3,
		maxEventTitleLines: 3,
		fetchInterval: 60 * 60 * 1000, // Update every hour
		animationSpeed: 2000,
		fade: true,
		fadePoint: 0.25, // Start on 1/4th of the list.
		urgency: 7,
		timeFormat: "relative",
		dateFormat: "MMM Do",
		dateEndFormat: "LT",
		fullDayEventDateFormat: "MMM Do",
		showEnd: false,
		showEndsOnlyWithDuration: false,
		getRelative: 6,
		hidePrivate: false,
		hideOngoing: false,
		hideTime: false,
		hideDuplicates: true,
		showTimeToday: false,
		colored: false,
		forceUseCurrentTime: false,
		tableClass: "small",
		calendars: [
			{
				symbol: "calendar-alt",
				url: "https://ics.calendarlabs.com/76/mm3137/US_Holidays.ics"
			}
		],
		customEvents: [
			// Array of {keyword: "", symbol: "", color: "", eventClass: ""} where Keyword is a regexp and symbol/color/eventClass are to be applied for matched
			{ keyword: ".*", transform: { search: "De verjaardag van ", replace: "" } },
			{ keyword: ".*", transform: { search: "'s birthday", replace: "" } }
		],
		locationTitleReplace: {
			"street ": ""
		},
		broadcastEvents: true,
		excludedEvents: [],
		hideEventsDeclinedBy: [], // Attendee email address(es) whose declined events are hidden
		sliceMultiDayEvents: false,
		broadcastPastEvents: false,
		nextDaysRelative: false,
		selfSignedCert: false,
		coloredText: false,
		coloredBorder: false,
		coloredSymbol: false,
		coloredBackground: false,
		limitDaysNeverSkip: false,
		flipDateHeaderTitle: false,
		updateOnFetch: true
	},

	// Define required scripts.
	getStyles () {
		return ["calendar.css", "font-awesome.css"];
	},

	// Define required scripts.
	getScripts () {
		return ["calendarutils.mjs", "moment.js", "moment-timezone.js"];
	},

	// Define required translations.
	getTranslations () {

		/*
		 * The translations for the default modules are defined in the core translation files.
		 * Therefore we can just return false. Otherwise we should have returned a dictionary.
		 * If you're trying to build your own module including translations, check out the documentation.
		 */
		return false;
	},

	// Override start method.
	start () {
		Log.info(`Starting module: ${this.name}`);

		if (this.config.colored) {
			Log.warn("[calendar] Your are using the deprecated config values 'colored'. Please switch to 'coloredSymbol' & 'coloredText'!");
			this.config.coloredText = true;
			this.config.coloredSymbol = true;
		}
		if (this.config.coloredSymbolOnly) {
			Log.warn("[calendar] Your are using the deprecated config values 'coloredSymbolOnly'. Please switch to 'coloredSymbol' & 'coloredText'!");
			this.config.coloredText = false;
			this.config.coloredSymbol = true;
		}

		// Set locale.
		moment.updateLocale(globalThis.config.language, CalendarUtils.getLocaleSpecification(globalThis.config.timeFormat));

		// clear data holder before start
		this.calendarData = {};

		// indicate no data available yet
		this.loaded = false;

		// current fetch errors, keyed by calendar ID
		this.errors = {};

		// tracks which calendar IDs have already been displayed
		this.calendarDisplayer = {};

		this.config.calendars.forEach((calendar) => {
			calendar.url = calendar.url.replace("webcal://", "http://");

			// we check user and password here for backwards compatibility with old configs
			if (calendar.user && calendar.pass) {
				Log.warn("[calendar] Deprecation warning: Please update your calendar authentication configuration.");
				Log.warn("https://docs.magicmirror.builders/modules/calendar.html#configuration-options");
				calendar.auth = {
					user: calendar.user,
					pass: calendar.pass
				};
			}

		});

		this.sendSocketNotification("GET_CALENDARS");

		// for backward compatibility titleReplace
		if (typeof this.config.titleReplace !== "undefined") {
			Log.warn("[calendar] Deprecation warning: Please consider upgrading your calendar titleReplace configuration to customEvents.");
			for (const [titlesearchstr, titlereplacestr] of Object.entries(this.config.titleReplace)) {
				this.config.customEvents.push({ keyword: ".*", transform: { search: titlesearchstr, replace: titlereplacestr } });
			}
		}

		this.selfUpdate();
	},

	notificationReceived (notification, payload) {
		if (notification === "FETCH_CALENDAR") {
			const calendarId = payload?.calendarId ?? this.calendarIdForUrl(payload?.url);
			if (this.getCalendarById(calendarId)) this.sendSocketNotification(notification, calendarId);
		}
	},

	// Override socket notification handler.
	socketNotificationReceived (notification, payload) {

		const calendarId = payload.calendarId;
		if (!this.getCalendarById(calendarId)) return;

		if (notification === "CALENDAR_EVENTS") {
			if (!this.calendarData[calendarId]) {
				this.calendarData[calendarId] = { events: null, checksum: null };
			}
			this.calendarData[calendarId].events = payload.events;

			// a successful fetch clears the error of this calendar; the UI must then be redrawn
			// even if the events did not change, otherwise the error stays visible
			const recovered = calendarId in this.errors;
			delete this.errors[calendarId];
			this.loaded = true;

			if (this.config.broadcastEvents) {
				this.broadcastEvents();
			}
			// if the checksum is the same
			if (!recovered && this.calendarData[calendarId].checksum === payload.checksum) {
				// then don't update the UI
				return;
			}
			// haven't seen or the checksum is different
			this.calendarData[calendarId].checksum = payload.checksum;

			if (!this.config.updateOnFetch && !recovered) {
				if (this.calendarDisplayer[calendarId] === undefined) {
					// calendar will never displayed, so display it
					this.updateDom(this.config.animationSpeed);
					// set this calendar as displayed
					this.calendarDisplayer[calendarId] = true;
				} else {
					Log.debug("[calendar] DOM not updated waiting self update()");
				}
				return;
			}
		} else if (notification === "CALENDAR_ERROR") {
			this.errors[calendarId] = this.translate(payload.error_type);
			this.loaded = true;
		}

		this.updateDom(this.config.animationSpeed);
	},

	/**
	 * Whether a fetch error should replace the whole calendar.
	 * Errors of single calendars are shown next to their events instead,
	 * unless there are no events to show or the error belongs to no calendar.
	 * @param {object[]} events the events that would be displayed
	 * @returns {boolean} true if the error should replace the calendar
	 */
	shouldShowError (events) {
		if ("" in this.errors) return true;
		return Object.keys(this.errors).length > 0 && events.length === 0;
	},

	/**
	 * Name used for a calendar in the stale note: its configured name, or else its hostname.
	 * @param {string} calendarId The calendar ID
	 * @returns {string} the label
	 */
	staleLabelForId (calendarId) {
		const name = this.calendarNameForId(calendarId);
		if (name) return name;
		const calendarUrl = this.getCalendarById(calendarId)?.url || calendarId;
		try {
			return new URL(calendarUrl).hostname;
		} catch {
			return calendarUrl;
		}
	},

	/**
	 * Text of the note shown for a calendar whose last fetch failed.
	 * @param {string} calendarId The calendar ID
	 * @returns {string} e.g. "Work: No internet connection."
	 */
	staleNoteText (calendarId) {
		return `${this.staleLabelForId(calendarId)}: ${this.errors[calendarId]}`;
	},

	/**
	 * Notes for all calendars whose last fetch failed, without duplicates
	 * (e.g. several unnamed calendars on the same host failing the same way).
	 * @returns {string[]} note texts
	 */
	staleNotes () {
		return [...new Set(Object.keys(this.errors).map((calendarId) => this.staleNoteText(calendarId)))];
	},

	/**
	 * Marks an event row as coming from a calendar whose last fetch failed.
	 * @param {HTMLElement} eventWrapper the event row
	 * @param {HTMLElement} symbolWrapper the symbol cell
	 * @param {HTMLElement} titleWrapper the title cell
	 */
	markStale (eventWrapper, symbolWrapper, titleWrapper) {
		eventWrapper.className += " stale";
		const icon = document.createElement("span");
		icon.className = "stale-icon fa-solid fa-triangle-exclamation";
		(this.config.displaySymbol ? symbolWrapper : titleWrapper).prepend(icon);
	},

	// Override dom generator.
	getDom () {
		const events = this.createEventList(true);
		const wrapper = document.createElement("table");
		wrapper.className = this.config.tableClass;

		if (this.shouldShowError(events)) {
			wrapper.innerHTML = this.translate("MODULE_CONFIG_ERROR", { MODULE_NAME: this.name, ERROR: Object.values(this.errors)[0] });
			wrapper.className = `${this.config.tableClass} dimmed`;
			return wrapper;
		}

		if (events.length === 0) {
			wrapper.innerHTML = this.loaded ? this.translate("EMPTY") : this.translate("LOADING");
			wrapper.className = `${this.config.tableClass} dimmed`;
			return wrapper;
		}

		let currentFadeStep = 0;
		let startFade;
		let fadeSteps;

		if (this.config.fade && this.config.fadePoint < 1) {
			if (this.config.fadePoint < 0) {
				this.config.fadePoint = 0;
			}
			startFade = events.length * this.config.fadePoint;
			fadeSteps = events.length - startFade;
		}

		let lastSeenDate = "";

		events.forEach((event, index) => {
			const eventStartDateMoment = this.timestampToMoment(event.startDate);
			const eventEndDateMoment = this.timestampToMoment(event.endDate);
			const dateAsString = eventStartDateMoment.format(this.config.dateFormat);
			if (this.config.timeFormat === "dateheaders") {
				if (lastSeenDate !== dateAsString) {
					const dateRow = document.createElement("tr");
					dateRow.className = "dateheader normal";
					if (event.today) dateRow.className += " today";
					else if (event.dayBeforeYesterday) dateRow.className += " dayBeforeYesterday";
					else if (event.yesterday) dateRow.className += " yesterday";
					else if (event.tomorrow) dateRow.className += " tomorrow";
					else if (event.dayAfterTomorrow) dateRow.className += " dayAfterTomorrow";

					const dateCell = document.createElement("td");
					dateCell.colSpan = "3";
					dateCell.innerHTML = dateAsString;
					dateCell.style.paddingTop = "10px";
					dateRow.appendChild(dateCell);
					wrapper.appendChild(dateRow);

					if (this.config.fade && index >= startFade) {
						//fading
						currentFadeStep = index - startFade;
						dateRow.style.opacity = 1 - (1 / fadeSteps) * currentFadeStep;
					}

					lastSeenDate = dateAsString;
				}
			}

			const eventWrapper = document.createElement("tr");

			if (this.config.coloredText) {
				eventWrapper.style.cssText = `color:${this.colorForId(event.calendarId, false)}`;
			}

			if (this.config.coloredBackground) {
				eventWrapper.style.backgroundColor = this.colorForId(event.calendarId, true);
			}

			if (this.config.coloredBorder) {
				eventWrapper.style.borderColor = this.colorForId(event.calendarId, false);
			}

			eventWrapper.className = "event-wrapper normal event";
			if (event.today) eventWrapper.className += " today";
			else if (event.dayBeforeYesterday) eventWrapper.className += " dayBeforeYesterday";
			else if (event.yesterday) eventWrapper.className += " yesterday";
			else if (event.tomorrow) eventWrapper.className += " tomorrow";
			else if (event.dayAfterTomorrow) eventWrapper.className += " dayAfterTomorrow";

			const symbolWrapper = document.createElement("td");

			if (this.config.displaySymbol) {
				if (this.config.coloredSymbol) {
					symbolWrapper.style.cssText = `color:${this.colorForId(event.calendarId, false)}`;
				}

				const symbolClass = this.symbolClassForId(event.calendarId);
				symbolWrapper.className = `symbol ${symbolClass}`;

				const symbols = this.symbolsForEvent(event);
				symbols.forEach((s) => {
					const symbol = document.createElement("span");
					symbol.className = s;
					symbolWrapper.appendChild(symbol);
				});
				eventWrapper.appendChild(symbolWrapper);
			} else if (this.config.timeFormat === "dateheaders") {
				const blankCell = document.createElement("td");
				blankCell.innerHTML = "&nbsp;&nbsp;&nbsp;";
				eventWrapper.appendChild(blankCell);
			}

			const titleWrapper = document.createElement("td");
			let repeatingCountTitle = "";

			if (this.config.displayRepeatingCountTitle && event.firstYear !== undefined) {
				repeatingCountTitle = this.countTitleForId(event.calendarId);

				if (repeatingCountTitle !== "") {
					const thisYear = eventStartDateMoment.year(),
						yearDiff = thisYear - event.firstYear;

					if (yearDiff > 0) {
						repeatingCountTitle = `, ${yearDiff} ${repeatingCountTitle}`;
					}
				}
			}

			// Color events if custom color or eventClass are specified
			if (this.config.customEvents.length > 0) {
				for (const ev in this.config.customEvents) {
					const needle = new RegExp(this.config.customEvents[ev].keyword, "gi");
					if (needle.test(event.title)) {
						if (typeof this.config.customEvents[ev].color !== "undefined" && this.config.customEvents[ev].color !== "") {
							// Respect parameter ColoredSymbolOnly also for custom events
							if (this.config.coloredText) {
								// Set only the color, cssText would remove the background and border color
								eventWrapper.style.color = this.config.customEvents[ev].color;
								titleWrapper.style.cssText = `color:${this.config.customEvents[ev].color}`;
							}
							if (this.config.displaySymbol && this.config.coloredSymbol) {
								symbolWrapper.style.cssText = `color:${this.config.customEvents[ev].color}`;
							}
						}
						if (typeof this.config.customEvents[ev].eventClass !== "undefined" && this.config.customEvents[ev].eventClass !== "") {
							eventWrapper.className += ` ${this.config.customEvents[ev].eventClass}`;
						}
					}
				}
			}

			titleWrapper.innerHTML = CalendarUtils.shorten(event.displayTitle, this.config.maxTitleLength, this.config.wrapEvents, this.config.maxTitleLines) + repeatingCountTitle;

			const titleClass = this.titleClassForId(event.calendarId);

			if (!this.config.coloredText) {
				titleWrapper.className = `title bright ${titleClass}`;
			} else {
				titleWrapper.className = `title ${titleClass}`;
			}

			if (event.calendarId in this.errors) {
				this.markStale(eventWrapper, symbolWrapper, titleWrapper);
			}

			if (this.config.timeFormat === "dateheaders") {
				this.renderDateHeadersEventTime(eventWrapper, titleWrapper, event, eventStartDateMoment, eventEndDateMoment);
			} else {
				const timeWrapper = document.createElement("td");

				eventWrapper.appendChild(titleWrapper);
				const now = moment();

				if (this.config.timeFormat === "absolute") {
					timeWrapper.innerHTML = CalendarUtils.buildAbsoluteTimeText(event, eventStartDateMoment, eventEndDateMoment, now, this.config, this.translate.bind(this));
				} else {
					timeWrapper.innerHTML = CalendarUtils.buildRelativeTimeText(event, eventStartDateMoment, eventEndDateMoment, now, this.config, this.translate.bind(this));
				}

				timeWrapper.className = `time light ${this.timeClassForId(event.calendarId)}`;
				eventWrapper.appendChild(timeWrapper);
			}

			// Create fade effect.
			if (index >= startFade) {
				currentFadeStep = index - startFade;
				eventWrapper.style.opacity = 1 - (1 / fadeSteps) * currentFadeStep;
			}
			wrapper.appendChild(eventWrapper);

			if (this.config.showLocation) {
				if (event.location !== false) {
					const locationRow = document.createElement("tr");
					locationRow.className = "event-wrapper-location normal xsmall light";
					if (event.today) locationRow.className += " today";
					else if (event.dayBeforeYesterday) locationRow.className += " dayBeforeYesterday";
					else if (event.yesterday) locationRow.className += " yesterday";
					else if (event.tomorrow) locationRow.className += " tomorrow";
					else if (event.dayAfterTomorrow) locationRow.className += " dayAfterTomorrow";

					if (this.config.displaySymbol) {
						const symbolCell = document.createElement("td");
						locationRow.appendChild(symbolCell);
					}

					if (this.config.coloredText) {
						locationRow.style.cssText = `color:${this.colorForId(event.calendarId, false)}`;
					}

					if (this.config.coloredBackground) {
						locationRow.style.backgroundColor = this.colorForId(event.calendarId, true);
					}

					if (this.config.coloredBorder) {
						locationRow.style.borderColor = this.colorForId(event.calendarId, false);
					}

					const descCell = document.createElement("td");
					descCell.className = "location";
					descCell.colSpan = "2";

					const transformedTitle = CalendarUtils.titleTransform(event.location, this.config.locationTitleReplace);
					descCell.innerHTML = CalendarUtils.shorten(transformedTitle, this.config.maxLocationTitleLength, this.config.wrapLocationEvents, this.config.maxEventTitleLines);
					locationRow.appendChild(descCell);

					wrapper.appendChild(locationRow);

					if (index >= startFade) {
						currentFadeStep = index - startFade;
						locationRow.style.opacity = 1 - (1 / fadeSteps) * currentFadeStep;
					}
				}
			}
		});

		// one note per calendar whose last fetch failed
		for (const text of this.staleNotes()) {
			const noteRow = document.createElement("tr");
			noteRow.className = "stale-note dimmed xsmall";
			const noteCell = document.createElement("td");
			noteCell.colSpan = "3";
			noteCell.textContent = text;
			noteRow.appendChild(noteCell);
			wrapper.appendChild(noteRow);
		}

		return wrapper;
	},

	/**
	 * converts the given timestamp to a moment with a timezone
	 * @param {number} timestamp timestamp from an event
	 * @returns {moment.Moment} moment with a timezone
	 */
	timestampToMoment (timestamp) {
		return moment(timestamp, "x").tz(moment.tz.guess());
	},

	/**
	 * Sets the relative day flags (today, yesterday, ...) on an event based on its day.
	 * @param {object} event The event to flag.
	 * @param {moment.Moment} dayMoment The day the event belongs to.
	 * @param {moment.Moment} now The current moment.
	 */
	setRelativeDayFlags (event, dayMoment, now) {
		event.today = dayMoment.isSame(now, "d");
		event.dayBeforeYesterday = dayMoment.isSame(now.clone().subtract(2, "days"), "d");
		event.yesterday = dayMoment.isSame(now.clone().subtract(1, "days"), "d");
		event.tomorrow = dayMoment.isSame(now.clone().add(1, "days"), "d");
		event.dayAfterTomorrow = dayMoment.isSame(now.clone().add(2, "days"), "d");
	},

	/**
	 * Creates the sorted list of all events.
	 * @param {boolean} limitNumberOfEntries Whether to filter returned events for display.
	 * @returns {object[]} Array with events.
	 */
	createEventList (limitNumberOfEntries) {
		const now = moment();
		const future = now.clone().startOf("day").add(this.config.maximumNumberOfDays, "days");

		let events = [];

		for (const calendarId in this.calendarData) {
			const calendar = this.calendarData[calendarId].events;
			const remainingEntries = this.maximumEntriesForId(calendarId);
			const maxPastDaysCompare = now.clone().subtract(this.maximumPastDaysForId(calendarId), "days");
			const calendarEvents = [];
			const addEvent = (event) => {
				// The entries of split events are compared one by one, because the list holds no whole multi-day events then
				if (limitNumberOfEntries && this.config.hideDuplicates && (this.listContainsEvent(events, event) || this.listContainsEvent(calendarEvents, event))) {
					return;
				}
				calendarEvents.push(event);
			};
			for (const e in calendar) {
				const event = JSON.parse(JSON.stringify(calendar[e])); // clone object
				const eventStartDateMoment = this.timestampToMoment(event.startDate);
				const eventEndDateMoment = this.timestampToMoment(event.endDate);

				if (this.config.hidePrivate && event.class === "PRIVATE") {
					// do not add the current event, skip it
					continue;
				}
				// The title as shown on screen; event.title stays untouched so customEvents keywords keep matching the original
				event.displayTitle = this.transformTitle(event.title);
				if (limitNumberOfEntries) {
					if (eventEndDateMoment.isBefore(maxPastDaysCompare)) {
						continue;
					}
					if (this.config.hideOngoing && eventStartDateMoment.isBefore(now)) {
						continue;
					}
				}

				event.calendarId = calendarId;
				this.setRelativeDayFlags(event, eventStartDateMoment, now);

				/*
				 * If sliceMultiDayEvents is enabled, an event spanning several calendar days is split into one entry per day.
				 * Otherwise, esp. in dateheaders mode, it is not clear how long these events are.
				 * dayCount is the number of calendar days the event touches (an end exactly at midnight does not add a day).
				 */
				const eventStartDay = eventStartDateMoment.clone().startOf("day");
				const eventEndDay = eventEndDateMoment.clone().startOf("day");
				const endsAtMidnight = !eventEndDateMoment.isAfter(eventEndDay);
				const dayCount = eventEndDay.diff(eventStartDay, "days") + (endsAtMidnight ? 0 : 1);
				if (this.config.sliceMultiDayEvents && dayCount > 1) {
					const splitEvents = [];
					// Each slice covers one day: it starts at the event start (first slice) or midnight,
					// and ends at the event end (last slice) or one millisecond before the next midnight.
					let sliceStart = eventStartDateMoment.clone();

					for (let dayNumber = 1; dayNumber <= dayCount; dayNumber++) {
						const isLastSlice = dayNumber === dayCount;
						const nextMidnight = sliceStart.clone().startOf("day").add(1, "day");

						const slice = JSON.parse(JSON.stringify(event)); // clone object
						slice.startDate = sliceStart.format("x");
						slice.endDate = isLastSlice ? event.endDate : nextMidnight.clone().subtract(1, "millisecond").format("x");
						slice.title = `${event.title} (${dayNumber}/${dayCount})`;
						slice.displayTitle = `${event.displayTitle} (${dayNumber}/${dayCount})`;
						this.setRelativeDayFlags(slice, sliceStart, now);
						splitEvents.push(slice);

						sliceStart = nextMidnight;
					}

					for (const splitEvent of splitEvents) {
						if (this.timestampToMoment(splitEvent.endDate).isAfter(now) && this.timestampToMoment(splitEvent.endDate).isSameOrBefore(future)) {
							addEvent(splitEvent);
						}
					}
				} else {
					addEvent(event);
				}
			}
			if (limitNumberOfEntries) {
				// sort entries before clipping
				calendarEvents.sort((a, b) => {
					return a.startDate - b.startDate;
				});
				Log.debug(`[calendar] pushing ${calendarEvents.length} events to total with room for ${remainingEntries}`);
				events = events.concat(calendarEvents.slice(0, remainingEntries));
				Log.debug(`[calendar] events for calendar=${events.length}`);
			} else {
				events = events.concat(calendarEvents);
			}
		}
		Log.info(`[calendar] sorting events count=${events.length}`);
		events.sort((a, b) => {
			return a.startDate - b.startDate;
		});

		if (!limitNumberOfEntries) {
			return events;
		}

		/*
		 * Keep unfinished events whose start falls within the configured number
		 * of calendar days, counting today as the first day.
		 */
		if (this.config.limitDays > 0 && events.length > 0) {
			const rangeStart = now.clone().startOf("day");
			const rangeEnd = rangeStart.clone().add(this.config.limitDays, "days");
			events = events.filter((event) => {
				const eventStart = this.timestampToMoment(event.startDate);
				const eventEnd = this.timestampToMoment(event.endDate);
				const startsWithinRange = eventStart.isSameOrAfter(rangeStart) && eventStart.isBefore(rangeEnd);
				const isUnfinished = eventEnd.isAfter(now);
				return startsWithinRange && isUnfinished;
			});
		}
		Log.info(`[calendar] slicing events total maxCount=${this.config.maximumEntries}`);
		return events.slice(0, this.config.maximumEntries);
	},

	/**
	 * Applies the title transforms of all customEvents whose keyword matches the title.
	 * @param {string} title The original event title
	 * @returns {string} The title as it will be displayed
	 */
	transformTitle (title) {
		let transformedTitle = title;
		for (const customEvent of this.config.customEvents) {
			if (typeof customEvent.transform === "object" && new RegExp(customEvent.keyword, "gi").test(title)) {
				transformedTitle = CalendarUtils.titleTransform(transformedTitle, [customEvent.transform]);
			}
		}
		return transformedTitle;
	},

	/**
	 * Checks whether the list already contains an event with the same displayed title and the same start and end time.
	 * Compares displayTitle (set in createEventList), so events that only differ by a prefix stripped by customEvents are duplicates.
	 * @param {object[]} eventList The events collected so far
	 * @param {object} event The event to look for
	 * @returns {boolean} True if a matching event is in the list
	 */
	listContainsEvent (eventList, event) {
		for (const evt of eventList) {
			if (evt.displayTitle === event.displayTitle && parseInt(evt.startDate) === parseInt(event.startDate) && parseInt(evt.endDate) === parseInt(event.endDate)) {
				return true;
			}
		}
		return false;
	},

	/**
	 * Retrieves the symbols for a specific event.
	 * @param {object} event Event to look for.
	 * @returns {string[]} The symbols
	 */
	symbolsForEvent (event) {
		let symbols = this.getCalendarPropertyAsArray(event.calendarId, "symbol", this.config.defaultSymbol);

		if (event.recurringEvent === true && this.hasCalendarProperty(event.calendarId, "recurringSymbol")) {
			symbols = this.mergeUnique(this.getCalendarPropertyAsArray(event.calendarId, "recurringSymbol", this.config.defaultSymbol), symbols);
		}

		if (event.fullDayEvent === true && this.hasCalendarProperty(event.calendarId, "fullDaySymbol")) {
			symbols = this.mergeUnique(this.getCalendarPropertyAsArray(event.calendarId, "fullDaySymbol", this.config.defaultSymbol), symbols);
		}

		// If custom symbol is set, replace event symbol
		for (const ev of this.config.customEvents) {
			if (typeof ev.symbol !== "undefined" && ev.symbol !== "") {
				const needle = new RegExp(ev.keyword, "gi");
				if (needle.test(event.title)) {
					// Get the class name from the custom event or fall back to the calendar configuration
					const className = ev.symbolClassName || this.getCalendarProperty(event.calendarId, "symbolClassName", this.config.defaultSymbolClassName);
					symbols[0] = className + ev.symbol;
					break;
				}
			}
		}

		return symbols;
	},

	mergeUnique (arr1, arr2) {
		return arr1.concat(
			arr2.filter((item) => {
				return arr1.indexOf(item) === -1;
			})
		);
	},

	createDateHeadersTimeWrapper (calendarId) {
		const timeWrapper = document.createElement("td");
		timeWrapper.className = `time light ${this.config.flipDateHeaderTitle ? "align-right " : "align-left "}${this.timeClassForId(calendarId)}`;
		timeWrapper.style.paddingLeft = "2px";
		timeWrapper.style.textAlign = this.config.flipDateHeaderTitle ? "right" : "left";
		return timeWrapper;
	},

	shouldShowDateHeadersTimedEnd (event) {
		return this.config.showEnd && (!this.config.showEndsOnlyWithDuration || CalendarUtils.hasEventDuration(event));
	},

	renderDateHeadersEventTime (eventWrapper, titleWrapper, event, eventStartDateMoment, eventEndDateMoment) {
		if (this.config.flipDateHeaderTitle) eventWrapper.appendChild(titleWrapper);

		if (event.fullDayEvent) {
			const adjustedEndMoment = CalendarUtils.getAdjustedFullDayEndMoment(eventEndDateMoment);
			if (this.config.showEnd && !this.config.showEndsOnlyWithDuration && !eventStartDateMoment.isSame(adjustedEndMoment, "d")) {
				const timeWrapper = this.createDateHeadersTimeWrapper(event.calendarId);
				timeWrapper.innerHTML = `-${CalendarUtils.capFirst(adjustedEndMoment.format(this.config.fullDayEventDateFormat))}`;
				eventWrapper.appendChild(timeWrapper);
				if (!this.config.flipDateHeaderTitle) titleWrapper.classList.add("align-right");
			} else {
				titleWrapper.colSpan = "2";
				titleWrapper.classList.add("align-left");
			}
		} else {
			const timeWrapper = this.createDateHeadersTimeWrapper(event.calendarId);
			timeWrapper.innerHTML = eventStartDateMoment.format("LT");

			// In dateheaders mode, keep the end as time-only to avoid redundant date info under a date header.
			if (this.shouldShowDateHeadersTimedEnd(event)) {
				timeWrapper.innerHTML += `-${CalendarUtils.capFirst(eventEndDateMoment.format("LT"))}`;
			}

			eventWrapper.appendChild(timeWrapper);
			if (!this.config.flipDateHeaderTitle) titleWrapper.classList.add("align-right");
		}

		if (!this.config.flipDateHeaderTitle) eventWrapper.appendChild(titleWrapper);
	},

	/**
	 * Resolves a public ID belonging to this instance.
	 * @param {string} calendarId Calendar identifier.
	 * @returns {object|undefined} The matching calendar configuration.
	 */
	getCalendarById (calendarId) {
		if (typeof calendarId !== "string") return undefined;
		const match = (/^(0|[1-9]\d*):(0|[1-9]\d*)$/).exec(calendarId);
		if (match && Number(match[1]) === this.data?.index) return this.config.calendars[Number(match[2])];
		return undefined;
	},

	/**
	 * Returns the public ID for a configured calendar URL.
	 * @param {string} url Configured calendar URL.
	 * @returns {string|undefined} Calendar ID, or undefined when the URL is not configured.
	 */
	calendarIdForUrl (url) {
		if (typeof url !== "string") return undefined;
		const normalizedUrl = url.replace("webcal://", "http://");
		const calendarIndex = this.config.calendars.findIndex((calendar) => calendar?.url === normalizedUrl);
		return calendarIndex < 0 ? undefined : `${this.data.index}:${calendarIndex}`;
	},

	/**
	 * Retrieves the symbolClass for a specific calendar.
	 * @param {string} calendarId The calendar ID
	 * @returns {string} The class to be used for the symbols of the calendar
	 */
	symbolClassForId (calendarId) {
		return this.getCalendarProperty(calendarId, "symbolClass", "");
	},

	/**
	 * Retrieves the titleClass for a specific calendar.
	 * @param {string} calendarId The calendar ID
	 * @returns {string} The class to be used for the title of the calendar
	 */
	titleClassForId (calendarId) {
		return this.getCalendarProperty(calendarId, "titleClass", "");
	},

	/**
	 * Retrieves the timeClass for a specific calendar.
	 * @param {string} calendarId The calendar ID
	 * @returns {string} The class to be used for the time of the calendar
	 */
	timeClassForId (calendarId) {
		return this.getCalendarProperty(calendarId, "timeClass", "");
	},

	/**
	 * Retrieves the calendar name.
	 * @param {string} calendarId The calendar ID
	 * @returns {string} The name of the calendar
	 */
	calendarNameForId (calendarId) {
		return this.getCalendarProperty(calendarId, "name", "");
	},

	/**
	 * Retrieves the color for a specific calendar.
	 * @param {string} calendarId The calendar ID
	 * @param {boolean} isBg Determines if we fetch the bgColor or not
	 * @returns {string} The color
	 */
	colorForId (calendarId, isBg) {
		return this.getCalendarProperty(calendarId, isBg ? "bgColor" : "color", "#fff");
	},

	/**
	 * Retrieves the count title for a specific calendar.
	 * @param {string} calendarId The calendar ID
	 * @returns {string} The title
	 */
	countTitleForId (calendarId) {
		return this.getCalendarProperty(calendarId, "repeatingCountTitle", this.config.defaultRepeatingCountTitle);
	},

	/**
	 * Retrieves the maximum entry count for a specific calendar.
	 * @param {string} calendarId The calendar ID
	 * @returns {number} The maximum entry count
	 */
	maximumEntriesForId (calendarId) {
		return this.getCalendarProperty(calendarId, "maximumEntries", this.config.maximumEntries);
	},

	/**
	 * Retrieves the maximum number of past days to show for a specific calendar.
	 * @param {string} calendarId The calendar ID
	 * @returns {number} The maximum past days count
	 */
	maximumPastDaysForId (calendarId) {
		return this.getCalendarProperty(calendarId, "pastDaysCount", this.config.pastDaysCount);
	},

	/**
	 * Helper method to retrieve a property for a specific calendar.
	 * @param {string} calendarId The calendar ID
	 * @param {string} property The property to look for
	 * @param {string} defaultValue The value if the property is not found
	 * @returns {string} The property
	 */
	getCalendarProperty (calendarId, property, defaultValue) {
		const calendar = this.getCalendarById(calendarId);
		return calendar?.hasOwnProperty(property) ? calendar[property] : defaultValue;
	},

	getCalendarPropertyAsArray (calendarId, property, defaultValue) {
		let p = this.getCalendarProperty(calendarId, property, defaultValue);
		if (property === "symbol" || property === "recurringSymbol" || property === "fullDaySymbol") {
			const className = this.getCalendarProperty(calendarId, "symbolClassName", this.config.defaultSymbolClassName);
			if (p instanceof Array) {
				const t = [];
				p.forEach((n) => { t.push(className + n); });
				p = t;
			}
			else p = className + p;
		}
		if (!(p instanceof Array)) p = [p];
		return p;
	},

	hasCalendarProperty (calendarId, property) {
		return !!this.getCalendarProperty(calendarId, property, undefined);
	},

	/**
	 * Broadcasts the events to all other modules for reuse.
	 * The all events available in one array, sorted on startDate.
	 */
	broadcastEvents () {
		const eventList = this.createEventList(false);
		for (const event of eventList) {
			event.symbol = this.symbolsForEvent(event);
			event.calendarName = this.calendarNameForId(event.calendarId);
			event.color = this.colorForId(event.calendarId, false);
			delete event.calendarId;
		}

		this.sendNotification("CALENDAR_EVENTS", eventList);
	},

	/**
	 * Refresh the DOM every minute if needed: When using relative date format for events that start
	 * or end in less than an hour, the date shows minute granularity and we want to keep that accurate.
	 * --
	 * When updateOnFetch is not set, it will Avoid fade out/in on updateDom when many calendars are used
	 * and it's allow to refresh The DOM every minute with animation speed too
	 * (because updateDom is not set in CALENDAR_EVENTS for this case)
	 */
	selfUpdate () {
		const ONE_MINUTE = 60 * 1000;
		setTimeout(
			() => {
				setInterval(() => {
					Log.debug("[calendar] self update");
					if (this.config.updateOnFetch) {
						this.updateDom(1);
					} else {
						this.updateDom(this.config.animationSpeed);
					}
				}, ONE_MINUTE);
			},
			ONE_MINUTE - (new Date() % ONE_MINUTE)
		);
	}
});
