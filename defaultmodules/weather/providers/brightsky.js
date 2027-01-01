import Log from "logger";
import { convertKmhToMs, getDateString, getSunTimes, isDayTime, validateAndRoundCoordinates } from "../provider-utils.js";
import WeatherProvider from "../weatherprovider.js";

// https://www.bigdatacloud.com/docs/api/free-reverse-geocode-to-city-api
const GEOCODE_BASE = "https://api.bigdatacloud.net/data/reverse-geocode-client";
const BRIGHTSKY_BASE = "https://api.brightsky.dev";
const ERROR_TRANSLATION_KEY = "MODULE_ERROR_UNSPECIFIED";

// Bright Sky icon aliases, see https://brightsky.dev/docs/#/operations/getWeather
const ICON_MAP = {
	"clear-day": ["day-sunny", "night-clear"],
	"clear-night": ["day-sunny", "night-clear"],
	"partly-cloudy-day": ["day-cloudy", "night-alt-cloudy"],
	"partly-cloudy-night": ["day-cloudy", "night-alt-cloudy"],
	cloudy: ["cloudy", "cloudy"],
	fog: ["day-fog", "night-fog"],
	wind: ["strong-wind", "strong-wind"],
	rain: ["day-rain", "night-alt-rain"],
	sleet: ["day-sleet", "night-alt-sleet"],
	snow: ["day-snow", "night-alt-snow"],
	hail: ["day-hail", "night-alt-hail"],
	thunderstorm: ["day-thunderstorm", "night-alt-thunderstorm"]
};

// Tie-break for the daily icon, most severe first
const ICON_SEVERITY = ["thunderstorm", "hail", "snow", "sleet", "rain", "fog", "wind", "cloudy", "partly-cloudy-day", "partly-cloudy-night", "clear-day", "clear-night"];

/**
 * Weather provider for Bright Sky, using DWD station observations and MOSMIX
 * forecasts. No API key is required, and coverage is best in Germany.
 * See https://brightsky.dev/.
 */
class BrightSkyProvider extends WeatherProvider {

	/**
	 * Creates a Bright Sky provider.
	 * @param {object} config The provider configuration.
	 */
	constructor (config) {
		super();
		this.config = {
			apiBase: BRIGHTSKY_BASE,
			lat: 0,
			lon: 0,
			type: "current",
			maxNumberOfDays: 5,
			maxEntries: 5,
			updateInterval: 10 * 60 * 1000,
			...config
		};
	}

	/**
	 * Validates configuration and initializes the forecast fetcher.
	 * @returns {Promise<void>}
	 */
	async initialize () {
		try {
			validateAndRoundCoordinates(this.config);
		} catch (error) {
			Log.error("[brightsky]", error.message);
			this.#sendError(error.message);
			return;
		}

		await this.#fetchLocation();
		this._createJSONFetcher({
			urlFactory: () => this.#getUrl(),
			reloadInterval: this.config.updateInterval,
			logContext: "weatherprovider.brightsky"
		}, (data) => this.#handleResponse(data));
	}

	/**
	 * Resolves a city name for the configured coordinates.
	 * @returns {Promise<void>}
	 */
	async #fetchLocation () {
		const params = new URLSearchParams({
			latitude: this.config.lat,
			longitude: this.config.lon,
			localityLanguage: this.config.lang || "en"
		});

		try {
			const response = await fetch(`${GEOCODE_BASE}?${params}`, { signal: AbortSignal.timeout(10000) });
			if (!response.ok) {
				throw new Error(`HTTP ${response.status}`);
			}
			const data = await response.json();
			if (data?.city) {
				this.locationName = data.principalSubdivisionCode ? `${data.city}, ${data.principalSubdivisionCode}` : data.city;
			}
		} catch (error) {
			Log.debug("[brightsky] Could not load location data:", error.message);
		}
	}

	/**
	 * Builds the request URL. Called before every fetch, so the requested date
	 * range always starts today, even after midnight.
	 * @returns {string} The URL for the configured weather type
	 */
	#getUrl () {
		const params = new URLSearchParams({ lat: this.config.lat, lon: this.config.lon });

		if (this.config.type === "current") {
			return `${this.config.apiBase}/current_weather?${params}`;
		}

		// The 00:00 record closes the previous day, so N days need N * 24 + 1 records from midnight.
		// Hourly also needs the already elapsed hours of today.
		const days = this.config.type === "hourly"
			? Math.ceil(this.config.maxEntries / 24) + 1
			: this.config.maxNumberOfDays;
		const start = new Date();
		start.setHours(0, 0, 0, 0);
		const end = new Date(start);
		end.setDate(end.getDate() + days);

		params.set("date", start.toISOString());
		params.set("last_date", end.toISOString());
		return `${this.config.apiBase}/weather?${params}`;
	}

	/**
	 * Processes a Bright Sky API response.
	 * @param {object} data The API response data.
	 * @returns {void}
	 */
	#handleResponse (data) {
		try {
			let weatherData;
			switch (this.config.type) {
				case "current":
					if (!data?.weather) throw new Error("Invalid API response");
					weatherData = this.#generateCurrentWeather(data.weather);
					break;
				case "forecast":
				case "daily":
					if (!Array.isArray(data?.weather)) throw new Error("Invalid API response");
					weatherData = this.#generateDailyForecast(data.weather);
					break;
				case "hourly":
					if (!Array.isArray(data?.weather)) throw new Error("Invalid API response");
					weatherData = this.#generateHourlyForecast(data.weather);
					break;
				default:
					throw new Error(`Unknown weather type: ${this.config.type}`);
			}

			this.onDataCallback?.(weatherData);
		} catch (error) {
			Log.error("[brightsky] Error processing weather data:", error);
			this.#sendError(error.message);
		}
	}

	/**
	 * Sends an error to the registered callback.
	 * @param {string} message The error message.
	 * @returns {void}
	 */
	#sendError (message) {
		this.onErrorCallback?.({ message, translationKey: ERROR_TRANSLATION_KEY });
	}

	/**
	 * Converts a current Bright Sky record into a weather object.
	 * @param {object} record The current weather record.
	 * @returns {object} The normalized current weather object.
	 */
	#generateCurrentWeather (record) {
		const date = new Date(record.timestamp);
		const { sunrise, sunset } = getSunTimes(date, this.config.lat, this.config.lon);
		const precipitation = record.precipitation_60 ?? record.precipitation_10;

		return {
			date,
			sunrise,
			sunset,
			temperature: record.temperature,
			humidity: record.relative_humidity,
			windSpeed: this.#toMs(record.wind_speed_60 ?? record.wind_speed_10),
			windFromDirection: record.wind_direction_60 ?? record.wind_direction_10,
			weatherType: this.#convertWeatherType(record.icon, isDayTime(date, sunrise, sunset)),
			precipitationAmount: precipitation,
			precipitationUnits: precipitation != null ? "mm" : null
		};
	}

	/**
	 * Converts Bright Sky records into hourly weather objects.
	 * @param {object[]} records Hourly weather records.
	 * @returns {object[]} Normalized hourly weather objects.
	 */
	#generateHourlyForecast (records) {
		const now = new Date();

		return records
			.map((record) => ({ record, date: new Date(record.timestamp) }))
			.filter(({ date }) => date > now)
			.map(({ record, date }) => {
				const { sunrise, sunset } = getSunTimes(date, this.config.lat, this.config.lon);
				return {
					date,
					sunrise,
					sunset,
					temperature: record.temperature,
					humidity: record.relative_humidity,
					windSpeed: this.#toMs(record.wind_speed),
					windFromDirection: record.wind_direction,
					weatherType: this.#convertWeatherType(record.icon, isDayTime(date, sunrise, sunset)),
					precipitationAmount: record.precipitation,
					precipitationUnits: record.precipitation != null ? "mm" : null,
					precipitationProbability: record.precipitation_probability
				};
			});
	}

	/**
	 * Aggregates the hourly records into calendar days (local time). Records
	 * describe the previous hour, so a record at 00:00 still belongs to the
	 * previous day. Days are kept complete, including past hours of today.
	 * @param {object[]} records Hourly Bright Sky weather records
	 * @returns {object[]} One weather object per day, starting today
	 */
	#generateDailyForecast (records) {
		const today = getDateString(new Date());
		const days = new Map();

		for (const record of records) {
			const intervalStart = new Date(new Date(record.timestamp).getTime() - 60 * 60 * 1000);
			const key = getDateString(intervalStart);
			if (key < today) continue;

			if (!days.has(key)) days.set(key, []);
			days.get(key).push(record);
		}

		return [...days.entries()]
			.slice(0, this.config.maxNumberOfDays)
			.map(([key, dayRecords]) => this.#aggregateDay(key, dayRecords))
			.filter((day) => day !== null);
	}

	/**
	 * Aggregates hourly records into one daily weather object.
	 * @param {string} key The local calendar date.
	 * @param {object[]} records Records belonging to that day.
	 * @returns {object|null} The aggregated daily weather object.
	 */
	#aggregateDay (key, records) {
		const temperatures = records.map((record) => record.temperature).filter(Number.isFinite);
		if (temperatures.length === 0) return null;

		const [year, month, day] = key.split("-").map(Number);
		const date = new Date(year, month - 1, day);
		const { sunrise, sunset } = getSunTimes(new Date(year, month - 1, day, 12), this.config.lat, this.config.lon);
		const daytimeRecords = records.filter((record) => isDayTime(new Date(record.timestamp), sunrise, sunset));
		const precipitation = this.#sum(records, "precipitation");
		const probabilities = records.map((record) => record.precipitation_probability).filter(Number.isFinite);
		const windSpeeds = records.map((record) => record.wind_speed).filter(Number.isFinite);

		return {
			date,
			sunrise,
			sunset,
			minTemperature: Math.min(...temperatures),
			maxTemperature: Math.max(...temperatures),
			temperature: (Math.min(...temperatures) + Math.max(...temperatures)) / 2,
			weatherType: this.#convertWeatherType(this.#mostFrequentIcon(daytimeRecords.length > 0 ? daytimeRecords : records), true),
			windSpeed: windSpeeds.length > 0 ? this.#toMs(Math.max(...windSpeeds)) : null,
			precipitationAmount: precipitation,
			precipitationUnits: precipitation != null ? "mm" : null,
			precipitationProbability: probabilities.length > 0 ? Math.max(...probabilities) : null
		};
	}

	/**
	 * Sums numeric values from matching records.
	 * @param {object[]} records Weather records.
	 * @param {string} field The numeric field to sum.
	 * @returns {number|null} The sum, or null when no values exist.
	 */
	#sum (records, field) {
		const values = records.map((record) => record[field]).filter(Number.isFinite);
		return values.length > 0 ? values.reduce((total, value) => total + value, 0) : null;
	}

	/**
	 * Finds the most frequent, most severe weather icon.
	 * @param {object[]} records Weather records.
	 * @returns {string|undefined} The selected icon, if available.
	 */
	#mostFrequentIcon (records) {
		const counts = new Map();
		for (const { icon } of records) {
			if (icon) counts.set(icon, (counts.get(icon) ?? 0) + 1);
		}
		const rank = (icon) => ICON_SEVERITY.indexOf(icon);
		return [...counts.entries()].sort((a, b) => b[1] - a[1] || rank(a[0]) - rank(b[0]))[0]?.[0];
	}

	/**
	 * Converts kilometers per hour to meters per second.
	 * @param {number} kmh Wind speed in kilometers per hour.
	 * @returns {number|null} Wind speed in meters per second.
	 */
	#toMs (kmh) {
		return Number.isFinite(kmh) ? convertKmhToMs(kmh) : null;
	}

	/**
	 * Converts a Bright Sky icon into a MagicMirror weather type.
	 * @param {string} icon The Bright Sky icon name.
	 * @param {boolean} dayTime Whether the weather time is daytime.
	 * @returns {string|null} The normalized MagicMirror weather type.
	 */
	#convertWeatherType (icon, dayTime) {
		const mapping = ICON_MAP[icon];
		if (!mapping) return null;
		return dayTime ? mapping[0] : mapping[1];
	}
}

export default BrightSkyProvider;
