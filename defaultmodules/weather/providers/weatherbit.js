import Log from "logger";
import WeatherProvider from "../weatherprovider.js";

/**
 * Provides weather data from the Weatherbit API.
 * See: https://www.weatherbit.io/
 */
class WeatherbitProvider extends WeatherProvider {

	/**
	 * Creates a Weatherbit provider.
	 * @param {object} config The provider configuration.
	 */
	constructor (config) {
		super();
		this.config = {
			apiBase: "https://api.weatherbit.io/v2.0",
			apiKey: "",
			lat: 0,
			lon: 0,
			type: "current",
			updateInterval: 10 * 60 * 1000,
			...config
		};
	}

	/**
	 * Initializes the fetcher after validating the API key.
	 * @returns {void}
	 */
	initialize () {
		if (!this.config.apiKey || this.config.apiKey === "YOUR_API_KEY_HERE") {
			Log.error("[weatherbit] No API key configured");
			if (this.onErrorCallback) {
				this.onErrorCallback({
					message: "Weatherbit API key required. Get one at https://www.weatherbit.io/",
					translationKey: "MODULE_ERROR_UNSPECIFIED"
				});
			}
			return;
		}

		this.#initializeFetcher();
	}

	/**
	 * Initializes the JSON fetcher for the selected weather type.
	 * @returns {void}
	 */
	#initializeFetcher () {
		const url = this.#getUrl();

		this._createJSONFetcher({
			url,
			reloadInterval: this.config.updateInterval,
			headers: {
				Accept: "application/json"
			},
			logContext: "weatherprovider.weatherbit"
		}, (data) => this.#handleResponse(data));
	}

	/**
	 * Builds the Weatherbit API URL.
	 * @returns {string} The API URL.
	 */
	#getUrl () {
		const endpoint = this.#getWeatherEndpoint();
		return `${this.config.apiBase}${endpoint}?lat=${this.config.lat}&lon=${this.config.lon}&units=M&key=${this.config.apiKey}`;
	}

	/**
	 * Gets the API endpoint for the configured weather type.
	 * @returns {string} The Weatherbit endpoint path.
	 */
	#getWeatherEndpoint () {
		switch (this.config.type) {
			case "hourly":
				return "/forecast/hourly";
			case "daily":
			case "forecast":
				return "/forecast/daily";
			case "current":
			default:
				return "/current";
		}
	}

	/**
	 * Processes an API response for the configured weather type.
	 * @param {object} data The Weatherbit API response.
	 * @returns {void}
	 */
	#handleResponse (data) {
		if (!data || !data.data || data.data.length === 0) {
			Log.error("[weatherbit] No usable data received");
			if (this.onErrorCallback) {
				this.onErrorCallback({
					message: "No usable data in API response",
					translationKey: "MODULE_ERROR_UNSPECIFIED"
				});
			}
			return;
		}

		let weatherData = null;

		switch (this.config.type) {
			case "current":
				weatherData = this.#generateCurrent(data);
				break;
			case "forecast":
			case "daily":
				weatherData = this.#generateDaily(data);
				break;
			case "hourly":
				weatherData = this.#generateHourly(data);
				break;
			default:
				Log.error(`[weatherbit] Unknown weather type: ${this.config.type}`);
				break;
		}

		if (weatherData && this.onDataCallback) {
			this.onDataCallback(weatherData);
		}
	}

	/**
	 * Converts current Weatherbit data into a weather object.
	 * @param {object} data The Weatherbit API response.
	 * @returns {object|null} The normalized weather object, or null if incomplete.
	 */
	#generateCurrent (data) {
		if (!data.data[0] || typeof data.data[0].temp === "undefined") {
			return null;
		}

		const current = data.data[0];

		const weather = {
			date: new Date(current.ts * 1000),
			temperature: parseFloat(current.temp),
			humidity: parseFloat(current.rh),
			windSpeed: parseFloat(current.wind_spd),
			windFromDirection: current.wind_dir ?? null,
			weatherType: this.#convertWeatherType(current.weather.icon),
			sunrise: this.#parseSunTime(current.sunrise, current),
			sunset: this.#parseSunTime(current.sunset, current)
		};

		return weather;
	}

	/**
	 * Converts a Weatherbit sun time, a UTC clock time without a date, into a date.
	 * @param {string|null} time The UTC time as HH:mm.
	 * @param {object} current The observation the sun time belongs to.
	 * @returns {Date|null} The time on the local day of the observation, or null if missing.
	 */
	#parseSunTime (time, current) {
		if (!time) return null;

		const [hours, minutes] = time.split(":").map(Number);
		const localDay = new Intl.DateTimeFormat("en-CA", { timeZone: current.timezone });
		const observationDay = localDay.format(current.ts * 1000);

		// The UTC date can be one day before or after the local date.
		for (const offset of [-1, 0, 1]) {
			const date = new Date(current.ts * 1000);
			date.setUTCDate(date.getUTCDate() + offset);
			date.setUTCHours(hours, minutes, 0, 0);
			if (localDay.format(date) === observationDay) return date;
		}

		return null;
	}

	/**
	 * Converts Weatherbit forecast data into daily weather objects.
	 * @param {object} data The Weatherbit API response.
	 * @returns {object[]} Normalized daily weather objects.
	 */
	#generateDaily (data) {
		const days = [];

		for (const forecast of data.data) {
			days.push({
				// A date-only string parses as UTC and can display as the previous day.
				date: new Date(`${forecast.valid_date ?? forecast.datetime}T00:00:00`),
				minTemperature: forecast.min_temp !== undefined ? parseFloat(forecast.min_temp) : null,
				maxTemperature: forecast.max_temp !== undefined ? parseFloat(forecast.max_temp) : null,
				precipitationAmount: forecast.precip !== undefined ? parseFloat(forecast.precip) : 0,
				precipitationProbability: forecast.pop !== undefined ? parseFloat(forecast.pop) : null,
				weatherType: this.#convertWeatherType(forecast.weather.icon)
			});
		}

		return days;
	}

	/**
	 * Converts Weatherbit forecast data into hourly weather objects.
	 * @param {object} data The Weatherbit API response.
	 * @returns {object[]} Normalized hourly weather objects.
	 */
	#generateHourly (data) {
		const hours = [];

		for (const forecast of data.data) {
			hours.push({
				date: new Date(forecast.timestamp_local),
				temperature: forecast.temp !== undefined ? parseFloat(forecast.temp) : null,
				precipitationAmount: forecast.precip !== undefined ? parseFloat(forecast.precip) : 0,
				precipitationProbability: forecast.pop !== undefined ? parseFloat(forecast.pop) : null,
				windSpeed: forecast.wind_spd !== undefined ? parseFloat(forecast.wind_spd) : null,
				windFromDirection: forecast.wind_dir ?? null,
				weatherType: this.#convertWeatherType(forecast.weather.icon)
			});
		}

		return hours;
	}

	/**
	 * Convert Weatherbit icon codes to weathericons.css icons
	 * See: https://www.weatherbit.io/api/codes
	 * @param {string} weatherType - Weatherbit icon code
	 * @returns {string|null} Weathericons.css icon name or null
	 */
	#convertWeatherType (weatherType) {
		const weatherTypes = {
			t01d: "day-thunderstorm",
			t01n: "night-alt-thunderstorm",
			t02d: "day-thunderstorm",
			t02n: "night-alt-thunderstorm",
			t03d: "thunderstorm",
			t03n: "thunderstorm",
			t04d: "day-thunderstorm",
			t04n: "night-alt-thunderstorm",
			t05d: "day-sleet-storm",
			t05n: "night-alt-sleet-storm",
			d01d: "day-sprinkle",
			d01n: "night-alt-sprinkle",
			d02d: "day-sprinkle",
			d02n: "night-alt-sprinkle",
			d03d: "day-showers",
			d03n: "night-alt-showers",
			r01d: "day-showers",
			r01n: "night-alt-showers",
			r02d: "day-rain",
			r02n: "night-alt-rain",
			r03d: "day-rain",
			r03n: "night-alt-rain",
			r04d: "day-sprinkle",
			r04n: "night-alt-sprinkle",
			r05d: "day-showers",
			r05n: "night-alt-showers",
			r06d: "day-showers",
			r06n: "night-alt-showers",
			f01d: "day-sleet",
			f01n: "night-alt-sleet",
			s01d: "day-snow",
			s01n: "night-alt-snow",
			s02d: "day-snow-wind",
			s02n: "night-alt-snow-wind",
			s03d: "snowflake-cold",
			s03n: "snowflake-cold",
			s04d: "day-rain-mix",
			s04n: "night-alt-rain-mix",
			s05d: "day-sleet",
			s05n: "night-alt-sleet",
			s06d: "day-snow",
			s06n: "night-alt-snow",
			a01d: "day-haze",
			a01n: "dust",
			a02d: "smoke",
			a02n: "smoke",
			a03d: "day-haze",
			a03n: "dust",
			a04d: "dust",
			a04n: "dust",
			a05d: "day-fog",
			a05n: "night-fog",
			a06d: "fog",
			a06n: "fog",
			c01d: "day-sunny",
			c01n: "night-clear",
			c02d: "day-sunny-overcast",
			c02n: "night-alt-partly-cloudy",
			c03d: "day-cloudy",
			c03n: "night-alt-cloudy",
			c04d: "cloudy",
			c04n: "cloudy",
			u00d: "rain-mix",
			u00n: "rain-mix"
		};

		return weatherTypes[weatherType] || null;
	}

}

export default WeatherbitProvider;
