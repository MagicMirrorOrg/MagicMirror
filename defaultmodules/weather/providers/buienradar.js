import Log from "logger";
import WeatherProvider from "../weatherprovider.js";

const BUIENRADAR_API_BASE = "https://forecast.buienradar.nl/2.0/forecast";
const ERROR_TRANSLATION_KEY = "MODULE_ERROR_UNSPECIFIED";
const TIMESTAMP_HAS_TIME_ZONE = /[zZ]|[+-]\d{2}:?\d{2}$/;
const BUIENRADAR_TIME_ZONE = "Europe/Amsterdam";

// Mapping from Buienradar icon code to weather-icons class names (https://erikflowers.github.io/weather-icons/).
// Icon filenames use the Buienradar code: https://cdn.buienradar.nl/resources/images/icons/weather/30x30/a.png
const WEATHER_ICON_MAP = {
	a: "day-sunny",
	aa: "night-clear",
	b: "day-cloudy",
	bb: "night-alt-cloudy",
	c: "cloudy",
	cc: "cloudy",
	d: "day-fog",
	dd: "night-fog",
	f: "day-sprinkle",
	ff: "night-alt-sprinkle",
	g: "day-storm-showers",
	gg: "night-alt-storm-showers",
	h: "day-rain",
	hh: "night-alt-rain",
	i: "day-rain-mix",
	ii: "night-alt-rain-mix",
	j: "day-cloudy",
	jj: "night-alt-cloudy",
	k: "day-showers",
	kk: "night-alt-showers",
	l: "showers",
	ll: "showers",
	m: "sprinkle",
	mm: "sprinkle",
	n: "day-haze",
	nn: "night-fog",
	o: "day-cloudy",
	oo: "night-alt-cloudy",
	p: "cloudy",
	pp: "cloudy",
	q: "showers",
	qq: "showers",
	r: "day-cloudy",
	rr: "night-alt-cloudy",
	s: "thunderstorm",
	ss: "thunderstorm",
	t: "snow",
	tt: "snow",
	u: "day-snow",
	uu: "night-alt-snow",
	v: "snow",
	vv: "snow",
	w: "rain-mix",
	ww: "rain-mix"
};

/**
 * Weather provider for Buienradar in the Netherlands and Belgium.
 * Uses metric units and does not require an API key.
 * See https://buienradar.nl.
 */
class BuienradarProvider extends WeatherProvider {

	/**
	 * Creates a Buienradar provider.
	 * @param {object} config The provider configuration.
	 */
	constructor (config) {
		super();
		this.config = {
			apiBase: BUIENRADAR_API_BASE,
			locationId: null,
			type: "current",
			maxEntries: 5,
			updateInterval: 10 * 60 * 1000,
			...config
		};
	}

	/**
	 * Validates configuration and initializes the JSON fetcher.
	 * @returns {void}
	 */
	initialize () {
		if (!this.config.locationId) {
			Log.error("[buienradar] No locationId configured");
			this.#sendErrorCallback("Buienradar locationId required. See https://www.buienradar.nl/overbuienradar/gratis-weerdata");
			return;
		}

		this.#initializeFetcher();
	}


	/**
	 * Initializes the Buienradar JSON fetcher.
	 * @returns {void}
	 */
	#initializeFetcher () {
		this._createJSONFetcher({
			url: this.#getUrl(),
			reloadInterval: this.config.updateInterval,
			headers: { "Cache-Control": "no-cache" },
			logContext: "weatherprovider.buienradar"
		}, (data) => this.#handleResponse(data));
	}

	/**
	 * Processes a Buienradar API response.
	 * @param {object} data The API response data.
	 * @returns {void}
	 */
	#handleResponse (data) {
		try {
			if (!Array.isArray(data?.days) || data.days.length === 0) {
				throw new Error("Invalid API response");
			}

			this.#setLocationName(data.location);

			let weatherData;
			switch (this.config.type) {
				case "current":
					weatherData = this.#generateCurrentWeather(data.days[0]);
					break;
				case "forecast":
				case "daily":
					weatherData = this.#generateDailyForecast(data.days);
					break;
				case "hourly":
					weatherData = this.#generateHourlyForecast(data.days);
					break;
				default:
					throw new Error(`Unknown weather type: ${this.config.type}`);
			}

			if (this.onDataCallback && weatherData) {
				this.onDataCallback(weatherData);
			}
		} catch (error) {
			Log.error("[buienradar] Error processing weather data:", error);
			this.#sendErrorCallback(error.message);
		}
	}

	/**
	 * Sends an error to the registered callback.
	 * @param {string} message The error message.
	 * @returns {void}
	 */
	#sendErrorCallback (message) {
		if (this.onErrorCallback) {
			this.onErrorCallback({
				message,
				translationKey: ERROR_TRANSLATION_KEY
			});
		}
	}

	/**
	 * Sets the display name for the selected location.
	 * @param {object} location Buienradar location data.
	 * @returns {void}
	 */
	#setLocationName (location) {
		if (location?.name) {
			this.locationName = location.name;
		}
	}

	/**
	 * Converts a Buienradar day into the current weather object.
	 * @param {object} day Buienradar day data.
	 * @returns {object} The normalized current weather object.
	 */
	#generateCurrentWeather (day) {
		const closestHour = this.#getClosestHour(day.hours ?? []);
		const weather = this.#parseHour(closestHour);

		const sunrise = this.#parseLocalTime(day.sunrise);
		if (sunrise) weather.sunrise = sunrise;

		const sunset = this.#parseLocalTime(day.sunset);
		if (sunset) weather.sunset = sunset;

		const minTemperature = this.#parseNumber(day.mintemp);
		if (minTemperature !== null) weather.minTemperature = minTemperature;

		const maxTemperature = this.#parseNumber(day.maxtemp);
		if (maxTemperature !== null) weather.maxTemperature = maxTemperature;

		return weather;
	}

	/**
	 * Converts Buienradar day data into daily weather objects.
	 * @param {object[]} days Buienradar day data.
	 * @returns {object[]} Normalized daily weather objects.
	 */
	#generateDailyForecast (days) {
		return days
			.slice(0, this.config.maxEntries)
			.map((day) => this.#parseDay(day));
	}

	/**
	 * Converts Buienradar hour data into hourly weather objects.
	 * @param {object[]} days Buienradar day data containing hours.
	 * @returns {object[]} Normalized hourly weather objects.
	 */
	#generateHourlyForecast (days) {
		const hours = [];

		for (const day of days) {
			for (const hour of day.hours ?? []) {
				hours.push(this.#parseHour(hour));
				if (hours.length >= this.config.maxEntries) {
					return hours;
				}
			}
		}

		return hours;
	}

	/**
	 * Parses one Buienradar daily forecast entry.
	 * @param {object} day Buienradar day data.
	 * @returns {object} The normalized daily weather object.
	 */
	#parseDay (day) {
		const weather = {};

		const date = this.#parseDate(day.date);
		if (date) weather.date = date;

		const minTemperature = this.#parseNumber(day.mintemp);
		if (minTemperature !== null) weather.minTemperature = minTemperature;

		const maxTemperature = this.#parseNumber(day.maxtemp);
		if (maxTemperature !== null) weather.maxTemperature = maxTemperature;

		const humidity = this.#parseNumber(day.humidity);
		if (humidity !== null) weather.humidity = humidity;

		const windSpeed = this.#parseNumber(day.windspeedms);
		if (windSpeed !== null) weather.windSpeed = windSpeed;

		const windFromDirection = this.#parseNumber(day.winddirectiondegrees);
		if (windFromDirection !== null) weather.windFromDirection = windFromDirection;

		this.#applyPrecipitation(weather, day);

		const sunrise = this.#parseLocalTime(day.sunrise);
		if (sunrise) weather.sunrise = sunrise;

		const sunset = this.#parseLocalTime(day.sunset);
		if (sunset) weather.sunset = sunset;

		weather.weatherType = this.#convertWeatherType(day.iconcode);

		return weather;
	}

	/**
	 * Parses one Buienradar hourly forecast entry.
	 * @param {object} hour Buienradar hour data.
	 * @returns {object} The normalized hourly weather object.
	 */
	#parseHour (hour) {
		const weather = {};

		const date = this.#parseDate(hour.datetimeutc) ?? this.#parseLocalTime(hour.datetime);
		if (date) weather.date = date;

		const temperature = this.#parseNumber(hour.temperature);
		if (temperature !== null) weather.temperature = temperature;

		const feelsLikeTemp = this.#parseNumber(hour.feeltemperature);
		if (feelsLikeTemp !== null) weather.feelsLikeTemp = feelsLikeTemp;

		const humidity = this.#parseNumber(hour.humidity);
		if (humidity !== null) weather.humidity = humidity;

		const windSpeed = this.#parseNumber(hour.windspeedms);
		if (windSpeed !== null) weather.windSpeed = windSpeed;

		const windFromDirection = this.#parseNumber(hour.winddirectiondegrees);
		if (windFromDirection !== null) weather.windFromDirection = windFromDirection;

		this.#applyPrecipitation(weather, hour);

		weather.weatherType = this.#convertWeatherType(hour.iconcode);

		return weather;
	}

	/**
	 * Applies precipitation amount and probability to a weather object.
	 * @param {object} weather The weather object to update.
	 * @param {object} source Source data containing precipitation values.
	 * @returns {void}
	 */
	#applyPrecipitation (weather, source) {
		const precipitationAmount = this.#parseNumber(source.precipitationmm);
		if (precipitationAmount !== null) {
			weather.precipitationAmount = precipitationAmount;
			weather.precipitationUnits = "mm";
		}

		const precipitationProbability = this.#parseNumber(source.precipitation);
		if (precipitationProbability !== null) {
			weather.precipitationProbability = precipitationProbability;
		}
	}

	/**
	 * Finds the hourly entry closest to the current time.
	 * @param {object[]} hours Buienradar hourly entries.
	 * @returns {object} The closest hourly entry, or an empty object.
	 */
	#getClosestHour (hours) {
		if (hours.length === 0) {
			return {};
		}

		const now = Date.now();
		let closest = hours[0];
		let closestDiff = Number.POSITIVE_INFINITY;

		for (const hour of hours) {
			const date = this.#parseDate(hour.datetimeutc) ?? this.#parseLocalTime(hour.datetime);
			if (!date) continue;

			const diff = Math.abs(date.getTime() - now);
			if (diff < closestDiff) {
				closestDiff = diff;
				closest = hour;
			}
		}

		return closest;
	}

	/**
	 * Builds the Buienradar API URL.
	 * @returns {string} The API URL.
	 */
	#getUrl () {
		const now = new Date();
		const year = now.getUTCFullYear();
		const month = `${now.getUTCMonth() + 1}`.padStart(2, "0");
		const day = `${now.getUTCDate()}`.padStart(2, "0");
		const hours = `${now.getUTCHours()}`.padStart(2, "0");
		const minutes = `${now.getUTCMinutes()}`.padStart(2, "0");
		const cacheBust = `${year}${month}${day}${hours}${minutes}`;
		const params = new URLSearchParams({ btc: cacheBust });

		return `${this.config.apiBase}/${this.config.locationId}?${params}`;
	}

	/**
	 * Parses a Buienradar date value, in UTC unless it has another time zone.
	 * @param {string|number|Date} value The source date value.
	 * @returns {Date|null} The parsed date, or null when invalid.
	 */
	#parseDate (value) {
		if (!value) return null;

		const text = `${value}`;
		const date = new Date(TIMESTAMP_HAS_TIME_ZONE.test(text) ? text : `${text}Z`);
		return Number.isNaN(date.getTime()) ? null : date;
	}

	/**
	 * Parses a Buienradar time as Dutch local time, unless it has a time zone.
	 * @param {string} value The source time value.
	 * @returns {Date|null} The parsed date, or null when invalid.
	 */
	#parseLocalTime (value) {
		const date = this.#parseDate(value);
		if (!date || typeof value !== "string" || TIMESTAMP_HAS_TIME_ZONE.test(value)) return date;

		const localTime = Date.parse(`${date.toLocaleString("sv-SE", { timeZone: BUIENRADAR_TIME_ZONE })}Z`);
		const offset = localTime - Math.floor(date.getTime() / 1000) * 1000;
		return new Date(date.getTime() - offset);
	}

	/**
	 * Parses a finite number from an API value.
	 * @param {unknown} value The source value.
	 * @returns {number|null} The parsed number, or null when invalid.
	 */
	#parseNumber (value) {
		const number = parseFloat(value);
		return Number.isFinite(number) ? number : null;
	}

	/**
	 * Converts a Buienradar icon code into a MagicMirror weather type.
	 * @param {string|number} icon The Buienradar icon code.
	 * @returns {string|null} The normalized MagicMirror weather type.
	 */
	#convertWeatherType (icon) {
		if (!icon) return null;
		return WEATHER_ICON_MAP[`${icon}`.toLowerCase()] ?? null;
	}
}

export default BuienradarProvider;
