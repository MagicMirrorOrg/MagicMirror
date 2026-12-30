import Log from "logger";
import { getSunTimes, isDayTime, getDateString, convertKmhToMs, cardinalToDegrees } from "../provider-utils.js";
import WeatherProvider from "../weatherprovider.js";
import HTTPFetcher from "../../../js/http_fetcher.mjs";

/**
 * Weather provider for Weather.gov (US National Weather Service).
 * Only works for US locations and does not require an API key.
 * https://weather-gov.github.io/api/general-faqs
 */
class WeatherGovProvider extends WeatherProvider {

	/**
	 * Creates a Weather.gov provider.
	 * @param {object} config The provider configuration.
	 */
	constructor (config) {
		super();
		this.config = {
			apiBase: "https://api.weather.gov/points/",
			lat: 0,
			lon: 0,
			type: "current",
			updateInterval: 10 * 60 * 1000,
			...config
		};

		this.initRetryCount = 0;
		this.initRetryTimer = null;

		// Weather.gov specific URLs (fetched during initialization)
		this.forecastURL = null;
		this.forecastHourlyURL = null;
		this.forecastGridDataURL = null;
		this.observationStationsURL = null;
		this.stationObsURL = null;
	}

	/**
	 * Initializes API URLs and the data fetcher.
	 * @returns {Promise<void>}
	 */
	async initialize () {
		// Add small random delay to prevent all instances from starting simultaneously
		// This reduces parallel DNS lookups which can cause EAI_AGAIN errors
		const staggerDelay = Math.random() * 3000; // 0-3 seconds
		await new Promise((resolve) => setTimeout(resolve, staggerDelay));

		try {
			await this.#fetchWeatherGovURLs();
			this.#initializeFetcher();
			this.initRetryCount = 0; // Reset on success
		} catch (error) {
			const errorInfo = this.#categorizeError(error);
			Log.error(`[weathergov] Initialization failed: ${errorInfo.message}`);

			// Retry on temporary errors (DNS, timeout, network)
			if (errorInfo.isRetryable && this.initRetryCount < 5) {
				this.initRetryCount++;
				const delay = HTTPFetcher.calculateBackoffDelay(this.initRetryCount);
				Log.info(`[weathergov] Will retry initialization in ${Math.round(delay / 1000)}s (attempt ${this.initRetryCount}/5)`);
				this.initRetryTimer = setTimeout(() => this.initialize(), delay);
			} else if (this.onErrorCallback) {
				this.onErrorCallback({
					message: errorInfo.message,
					translationKey: "MODULE_ERROR_UNSPECIFIED"
				});
			}
		}
	}

	/**
	 * Categorizes an initialization error and whether it is retryable.
	 * @param {Error & {cause?: Error}} error The initialization error.
	 * @returns {{message: string, isRetryable: boolean}} Error details.
	 */
	#categorizeError (error) {
		const cause = error.cause || error;
		const code = cause.code || "";

		if (code === "EAI_AGAIN" || code === "ENOTFOUND") {
			return {
				message: "DNS lookup failed for api.weather.gov - check your internet connection",
				isRetryable: true
			};
		}
		if (code === "ETIMEDOUT" || code === "ECONNREFUSED" || code === "ECONNRESET") {
			return {
				message: `Network error: ${code} - api.weather.gov may be temporarily unavailable`,
				isRetryable: true
			};
		}
		if (error.name === "AbortError") {
			return {
				message: "Request timeout - api.weather.gov is responding slowly",
				isRetryable: true
			};
		}

		return {
			message: error.message || "Unknown error",
			isRetryable: false
		};
	}

	/**
	 * Stops scheduled initialization retries and fetch work.
	 * @returns {void}
	 */
	stop () {
		super.stop();
		clearTimeout(this.initRetryTimer);
		this.initRetryTimer = null;
	}

	/**
	 * Resolves the forecast and observation URLs from Weather.gov.
	 * @returns {Promise<void>}
	 */
	async #fetchWeatherGovURLs () {
		// Step 1: Get grid point data
		const pointsUrl = `${this.config.apiBase}${this.config.lat},${this.config.lon}`;

		const controller = new AbortController();
		const timeoutId = setTimeout(() => controller.abort(), 120000); // 120 second timeout - DNS can be slow

		try {
			const pointsResponse = await fetch(pointsUrl, {
				signal: controller.signal,
				headers: {
					"User-Agent": "MagicMirror",
					Accept: "application/geo+json"
				}
			});

			if (!pointsResponse.ok) {
				throw new Error(`Failed to fetch grid point: HTTP ${pointsResponse.status}`);
			}

			const pointsData = await pointsResponse.json();

			if (!pointsData || !pointsData.properties) {
				throw new Error("Invalid grid point data");
			}

			// Extract location name
			const relLoc = pointsData.properties.relativeLocation?.properties;
			if (relLoc) {
				this.locationName = `${relLoc.city}, ${relLoc.state}`;
			}

			// Store forecast URLs
			this.forecastURL = `${pointsData.properties.forecast}?units=si`;
			this.forecastHourlyURL = `${pointsData.properties.forecastHourly}?units=si`;
			this.forecastGridDataURL = pointsData.properties.forecastGridData;
			this.observationStationsURL = pointsData.properties.observationStations;

			// Step 2: Get observation station URL
			const stationsResponse = await fetch(this.observationStationsURL, {
				signal: controller.signal,
				headers: {
					"User-Agent": "MagicMirror",
					Accept: "application/geo+json"
				}
			});

			if (!stationsResponse.ok) {
				throw new Error(`Failed to fetch observation stations: HTTP ${stationsResponse.status}`);
			}

			const stationsData = await stationsResponse.json();

			if (!stationsData || !stationsData.features || stationsData.features.length === 0) {
				throw new Error("No observation stations found");
			}

			this.stationObsURL = `${stationsData.features[0].id}/observations/latest`;

			Log.log(`[weathergov] Initialized for ${this.locationName}`);
		} finally {
			clearTimeout(timeoutId);
		}
	}

	/**
	 * Initializes the fetcher for the selected weather type.
	 * @returns {void}
	 */
	#initializeFetcher () {
		let url;

		switch (this.config.type) {
			case "current":
				url = this.stationObsURL;
				break;
			case "forecast":
			case "daily":
				url = this.forecastURL;
				break;
			case "hourly":
				url = this.forecastHourlyURL;
				break;
			default:
				url = this.stationObsURL;
		}

		this._createJSONFetcher({
			url,
			reloadInterval: this.config.updateInterval,
			timeout: 60000, // 60 seconds - weather.gov can be slow
			headers: {
				"User-Agent": "MagicMirror",
				Accept: "application/geo+json",
				"Cache-Control": "no-cache"
			},
			logContext: "weatherprovider.weathergov"
		}, (data) => this.#handleResponse(data));
	}

	/**
	 * Processes a Weather.gov API response.
	 * @param {object} data The API response data.
	 * @returns {void}
	 */
	#handleResponse (data) {
		try {
			let weatherData;

			switch (this.config.type) {
				case "current":
					if (!data.properties) {
						throw new Error("Invalid current weather data");
					}
					weatherData = this.#generateWeatherObjectFromCurrentWeather(data.properties);
					break;
				case "forecast":
				case "daily":
					if (!data.properties || !data.properties.periods) {
						throw new Error("Invalid forecast data");
					}
					weatherData = this.#generateWeatherObjectsFromForecast(data.properties.periods);
					break;
				case "hourly":
					if (!data.properties || !data.properties.periods) {
						throw new Error("Invalid hourly data");
					}
					weatherData = this.#generateWeatherObjectsFromHourly(data.properties.periods);
					break;
				default:
					throw new Error(`Unknown weather type: ${this.config.type}`);
			}

			if (this.onDataCallback) {
				this.onDataCallback(weatherData);
			}
		} catch (error) {
			Log.error("[weathergov] Error processing weather data:", error);
			if (this.onErrorCallback) {
				this.onErrorCallback({
					message: error.message,
					translationKey: "MODULE_ERROR_UNSPECIFIED"
				});
			}
		}
	}

	/**
	 * Converts current observation data into a weather object.
	 * @param {object} currentWeatherData Current observation properties.
	 * @returns {object} The normalized weather object.
	 */
	#generateWeatherObjectFromCurrentWeather (currentWeatherData) {
		const current = {};

		current.date = new Date(currentWeatherData.timestamp);
		current.temperature = currentWeatherData.temperature.value;
		current.windSpeed = convertKmhToMs(currentWeatherData.windSpeed.value); // Observations are in km/h
		current.windFromDirection = currentWeatherData.windDirection.value;
		current.minTemperature = currentWeatherData.minTemperatureLast24Hours?.value;
		current.maxTemperature = currentWeatherData.maxTemperatureLast24Hours?.value;
		current.humidity = Math.round(currentWeatherData.relativeHumidity.value);
		current.precipitationAmount = currentWeatherData.precipitationLastHour?.value ?? currentWeatherData.precipitationLast3Hours?.value;

		// Feels like temperature
		if (currentWeatherData.heatIndex.value !== null) {
			current.feelsLikeTemp = currentWeatherData.heatIndex.value;
		} else if (currentWeatherData.windChill.value !== null) {
			current.feelsLikeTemp = currentWeatherData.windChill.value;
		} else {
			current.feelsLikeTemp = currentWeatherData.temperature.value;
		}

		// Calculate sunrise/sunset (not provided by weather.gov)
		const { sunrise, sunset, alwaysDown } = getSunTimes(current.date, this.config.lat, this.config.lon);
		current.sunrise = sunrise;
		current.sunset = sunset;

		// Determine if daytime
		const isDay = isDayTime(current.date, current.sunrise, current.sunset, alwaysDown);
		current.weatherType = this.#convertWeatherType(currentWeatherData.textDescription, isDay);

		return current;
	}

	/**
	 * Get the calendar day of a forecast period as it is at the forecast location.
	 * The API gives `startTime` with the location's own UTC offset (for example "2026-02-06T16:00:00-05:00").
	 * Reading the day from that text keeps the grouping independent of the timezone of the
	 * computer running MagicMirror. Without such a text the timezone of the computer is used.
	 * @param {string} startTime The `startTime` of a forecast period.
	 * @param {Date} date The same moment as a Date.
	 * @returns {string} The day as "YYYY-MM-DD" at the forecast location.
	 */
	#getLocalDay (startTime, date) {
		const match = (/^(\d{4}-\d{2}-\d{2})T/u).exec(startTime);
		return match ? match[1] : getDateString(date);
	}

	/**
	 * Converts forecast periods into daily weather objects.
	 * @param {object[]} forecasts Weather.gov forecast periods.
	 * @returns {object[]} Normalized daily weather objects.
	 */
	#generateWeatherObjectsFromForecast (forecasts) {
		const days = [];
		let minTemp = [];
		let maxTemp = [];
		let date = "";
		let weather = {};

		for (const forecast of forecasts) {
			const forecastDate = new Date(forecast.startTime);
			const dateStr = this.#getLocalDay(forecast.startTime, forecastDate);
			const precipitationProbability = forecast.probabilityOfPrecipitation?.value ?? null;

			if (date !== dateStr) {
				// New day
				if (date !== "") {
					weather.minTemperature = Math.min(...minTemp);
					weather.maxTemperature = Math.max(...maxTemp);
					days.push(weather);
				}

				weather = {};
				minTemp = [];
				maxTemp = [];
				date = dateStr;

				weather.date = forecastDate;
				weather.precipitationProbability = precipitationProbability;
				weather.weatherType = this.#convertWeatherType(forecast.shortForecast, forecast.isDaytime);
			}

			// A day can start with an "Overnight" period, so prefer the weather type of the daytime period
			if (forecast.isDaytime) {
				weather.weatherType = this.#convertWeatherType(forecast.shortForecast, forecast.isDaytime) ?? weather.weatherType;
			}

			// A missing probability is not the same as 0%, so it stays null when no period of the day has one
			if (precipitationProbability !== null) {
				weather.precipitationProbability = Math.max(weather.precipitationProbability, precipitationProbability);
			}

			minTemp.push(forecast.temperature);
			maxTemp.push(forecast.temperature);
		}

		// Last day
		if (date !== "") {
			weather.minTemperature = Math.min(...minTemp);
			weather.maxTemperature = Math.max(...maxTemp);
			days.push(weather);
		}

		return days;
	}

	/**
	 * Converts forecast periods into hourly weather objects.
	 * @param {object[]} forecasts Weather.gov hourly forecast periods.
	 * @returns {object[]} Normalized hourly weather objects.
	 */
	#generateWeatherObjectsFromHourly (forecasts) {
		const hours = [];

		for (const forecast of forecasts) {
			const weather = {};

			weather.date = new Date(forecast.startTime);

			// Parse wind speed
			const windSpeedStr = forecast.windSpeed;
			let windSpeed = windSpeedStr;
			if (windSpeedStr.includes(" ")) {
				windSpeed = windSpeedStr.split(" ")[0];
			}
			weather.windSpeed = convertKmhToMs(parseFloat(windSpeed));
			weather.windFromDirection = cardinalToDegrees(forecast.windDirection);
			weather.temperature = forecast.temperature;
			weather.precipitationProbability = forecast.probabilityOfPrecipitation?.value ?? 0;
			weather.weatherType = this.#convertWeatherType(forecast.shortForecast, forecast.isDaytime);

			hours.push(weather);
		}

		return hours;
	}

	/**
	 * Converts a Weather.gov description into a MagicMirror weather type.
	 * @param {string} weatherType The Weather.gov weather description.
	 * @param {boolean} isDaytime Whether the forecast period is daytime.
	 * @returns {string|null} The normalized MagicMirror weather type.
	 */
	#convertWeatherType (weatherType, isDaytime) {
		// https://w1.weather.gov/xml/current_obs/weather.php

		if (weatherType.includes("Cloudy") || weatherType.includes("Partly")) {
			return isDaytime ? "day-cloudy" : "night-cloudy";
		} else if (weatherType.includes("Overcast")) {
			return isDaytime ? "cloudy" : "night-cloudy";
		} else if (weatherType.includes("Freezing") || weatherType.includes("Ice")) {
			return "rain-mix";
		} else if (weatherType.includes("Snow")) {
			return isDaytime ? "snow" : "night-snow";
		} else if (weatherType.includes("Thunderstorm")) {
			return isDaytime ? "thunderstorm" : "night-thunderstorm";
		} else if (weatherType.includes("Showers")) {
			return isDaytime ? "showers" : "night-showers";
		} else if (weatherType.includes("Rain") || weatherType.includes("Drizzle")) {
			return isDaytime ? "rain" : "night-rain";
		} else if (weatherType.includes("Breezy") || weatherType.includes("Windy")) {
			return isDaytime ? "cloudy-windy" : "night-alt-cloudy-windy";
		} else if (weatherType.includes("Fair") || weatherType.includes("Clear") || weatherType.includes("Few") || weatherType.includes("Sunny")) {
			return isDaytime ? "day-sunny" : "night-clear";
		} else if (weatherType.includes("Dust") || weatherType.includes("Sand")) {
			return "dust";
		} else if (weatherType.includes("Fog")) {
			return "fog";
		} else if (weatherType.includes("Smoke")) {
			return "smoke";
		} else if (weatherType.includes("Haze")) {
			return "day-haze";
		}

		return null;
	}
}

export default WeatherGovProvider;
