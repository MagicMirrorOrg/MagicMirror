import Log from "logger";
import { getSunTimes } from "../provider-utils.js";
import WeatherProvider from "../weatherprovider.js";

/**
 * Provides weather data from the UK Met Office Data Hub.
 * For more information: https://www.metoffice.gov.uk/services/data/datapoint/notifications/weather-datahub
 *
 * Data available:
 * - Hourly data for next 2 days (for current weather)
 * - 3-hourly data for next 7 days (for hourly forecasts)
 * - Daily data for next 7 days (for daily forecasts)
 *
 * Free accounts limited to 360 requests/day per service (once every 4 minutes)
 */
class UkMetOfficeDataHubProvider extends WeatherProvider {

	/**
	 * Creates a UK Met Office Data Hub provider.
	 * @param {object} config The provider configuration.
	 */
	constructor (config) {
		super();
		this.config = {
			apiBase: "https://data.hub.api.metoffice.gov.uk/sitespecific/v0/point/",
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
			Log.error("[ukmetofficedatahub] No API key configured");
			if (this.onErrorCallback) {
				this.onErrorCallback({
					message: "UK Met Office DataHub API key required. Get one at https://datahub.metoffice.gov.uk/",
					translationKey: "MODULE_ERROR_UNSPECIFIED"
				});
			}
			return;
		}

		this.#initializeFetcher();
	}

	/**
	 * Initializes the JSON fetcher for the configured weather type.
	 * @returns {void}
	 */
	#initializeFetcher () {
		const forecastType = this.#getForecastType();
		const url = this.#getUrl(forecastType);

		this._createJSONFetcher({
			url,
			reloadInterval: this.config.updateInterval,
			headers: {
				Accept: "application/json",
				apikey: this.config.apiKey
			},
			logContext: "weatherprovider.ukmetofficedatahub"
		}, (data) => this.#handleResponse(data));
	}

	/**
	 * Gets the API forecast type for the configured weather type.
	 * @returns {string} The Data Hub forecast type.
	 */
	#getForecastType () {
		switch (this.config.type) {
			case "hourly":
				return "three-hourly";
			case "forecast":
			case "daily":
				return "daily";
			case "current":
			default:
				return "hourly";
		}
	}

	/**
	 * Builds the Data Hub forecast URL.
	 * @param {string} forecastType The Data Hub forecast type.
	 * @returns {string} The API URL.
	 */
	#getUrl (forecastType) {
		const base = this.config.apiBase.endsWith("/") ? this.config.apiBase : `${this.config.apiBase}/`;
		const queryStrings = `?latitude=${this.config.lat}&longitude=${this.config.lon}&includeLocationName=true`;
		return `${base}${forecastType}${queryStrings}`;
	}

	/**
	 * Processes a Data Hub API response.
	 * @param {object} data The API response data.
	 * @returns {void}
	 */
	#handleResponse (data) {
		if (!data || !data.features || !data.features[0] || !data.features[0].properties || !data.features[0].properties.timeSeries || data.features[0].properties.timeSeries.length === 0) {
			Log.error("[ukmetofficedatahub] No usable data received");
			if (this.onErrorCallback) {
				this.onErrorCallback({
					message: "No usable data in API response",
					translationKey: "MODULE_ERROR_UNSPECIFIED"
				});
			}
			return;
		}

		let weatherData;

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
				Log.error(`[ukmetofficedatahub] Unknown weather type: ${this.config.type}`);
				if (this.onErrorCallback) {
					this.onErrorCallback({
						message: `Unknown weather type: ${this.config.type}`,
						translationKey: "MODULE_ERROR_UNSPECIFIED"
					});
				}
				return;
		}

		if (weatherData && this.onDataCallback) {
			this.onDataCallback(weatherData);
		}
	}

	/**
	 * Converts hourly Data Hub data into the current weather object.
	 * @param {object} data The API response data.
	 * @returns {object|null} The normalized current weather object.
	 */
	#generateCurrent (data) {
		const timeSeries = data.features[0].properties.timeSeries;
		const now = new Date();

		// Find the hour that contains current time
		for (const hour of timeSeries) {
			const forecastTime = new Date(hour.time);
			const oneHourLater = new Date(forecastTime.getTime() + 60 * 60 * 1000);

			if (now >= forecastTime && now < oneHourLater) {
				const current = {
					date: forecastTime,
					temperature: hour.screenTemperature || null,
					minTemperature: hour.minScreenAirTemp || null,
					maxTemperature: hour.maxScreenAirTemp || null,
					windSpeed: hour.windSpeed10m || null,
					windFromDirection: hour.windDirectionFrom10m || null,
					weatherType: this.#convertWeatherType(hour.significantWeatherCode),
					humidity: hour.screenRelativeHumidity || null,
					rain: hour.totalPrecipAmount || 0,
					snow: hour.totalSnowAmount || 0,
					precipitationAmount: (hour.totalPrecipAmount || 0) + (hour.totalSnowAmount || 0),
					precipitationProbability: hour.probOfPrecipitation || null,
					feelsLikeTemp: hour.feelsLikeTemperature ?? null,
					sunrise: null,
					sunset: null
				};

				// Calculate sunrise/sunset using SunCalc
				const { sunrise, sunset } = getSunTimes(now, this.config.lat, this.config.lon);
				current.sunrise = sunrise;
				current.sunset = sunset;

				return current;
			}
		}

		// Fallback to first hour if no match found
		const firstHour = timeSeries[0];
		const current = {
			date: new Date(firstHour.time),
			temperature: firstHour.screenTemperature || null,
			windSpeed: firstHour.windSpeed10m || null,
			windFromDirection: firstHour.windDirectionFrom10m || null,
			weatherType: this.#convertWeatherType(firstHour.significantWeatherCode),
			humidity: firstHour.screenRelativeHumidity || null,
			rain: firstHour.totalPrecipAmount || 0,
			snow: firstHour.totalSnowAmount || 0,
			precipitationAmount: (firstHour.totalPrecipAmount || 0) + (firstHour.totalSnowAmount || 0),
			precipitationProbability: firstHour.probOfPrecipitation || null,
			feelsLikeTemp: firstHour.feelsLikeTemperature ?? null,
			sunrise: null,
			sunset: null
		};

		const { sunrise, sunset } = getSunTimes(now, this.config.lat, this.config.lon);
		current.sunrise = sunrise;
		current.sunset = sunset;

		return current;
	}

	/**
	 * Converts Data Hub data into daily weather objects.
	 * @param {object} data The API response data.
	 * @returns {object[]} Normalized daily weather objects.
	 */
	#generateDaily (data) {
		const timeSeries = data.features[0].properties.timeSeries;
		const days = [];
		const today = new Date();
		today.setHours(0, 0, 0, 0);

		for (const day of timeSeries) {
			const forecastDate = new Date(day.time);
			forecastDate.setHours(0, 0, 0, 0);

			// Only include today and future days
			if (forecastDate >= today) {
				days.push({
					date: new Date(day.time),
					minTemperature: day.nightMinScreenTemperature || null,
					maxTemperature: day.dayMaxScreenTemperature || null,
					temperature: day.dayMaxScreenTemperature || null,
					windSpeed: day.midday10MWindSpeed || null,
					windFromDirection: day.midday10MWindDirection || null,
					weatherType: this.#convertWeatherType(day.daySignificantWeatherCode),
					humidity: day.middayRelativeHumidity || null,
					rain: day.dayProbabilityOfRain || 0,
					snow: day.dayProbabilityOfSnow || 0,
					precipitationAmount: 0,
					precipitationProbability: day.dayProbabilityOfPrecipitation || null,
					feelsLikeTemp: day.dayMaxFeelsLikeTemp ?? null
				});
			}
		}

		return days;
	}

	/**
	 * Converts Data Hub data into hourly weather objects.
	 * @param {object} data The API response data.
	 * @returns {object[]} Normalized hourly weather objects.
	 */
	#generateHourly (data) {
		const timeSeries = data.features[0].properties.timeSeries;
		const hours = [];

		for (const hour of timeSeries) {
			// 3-hourly data uses maxScreenAirTemp/minScreenAirTemp, not screenTemperature
			const temp = hour.screenTemperature !== undefined
				? hour.screenTemperature
				: (hour.maxScreenAirTemp !== undefined && hour.minScreenAirTemp !== undefined)
					? (hour.maxScreenAirTemp + hour.minScreenAirTemp) / 2
					: null;

			hours.push({
				date: new Date(hour.time),
				temperature: temp,
				windSpeed: hour.windSpeed10m || null,
				windFromDirection: hour.windDirectionFrom10m || null,
				weatherType: this.#convertWeatherType(hour.significantWeatherCode),
				humidity: hour.screenRelativeHumidity || null,
				rain: hour.totalPrecipAmount || 0,
				snow: hour.totalSnowAmount || 0,
				precipitationAmount: (hour.totalPrecipAmount || 0) + (hour.totalSnowAmount || 0),
				precipitationProbability: hour.probOfPrecipitation || null,
				feelsLikeTemp: hour.feelsLikeTemp ?? null
			});
		}

		return hours;
	}

	/**
	 * Convert Met Office significant weather code to weathericons.css icon
	 * See: https://metoffice.apiconnect.ibmcloud.com/metoffice/production/node/264
	 * @param {number} weatherType - Met Office weather code
	 * @returns {string|null} Weathericons.css icon name or null
	 */
	#convertWeatherType (weatherType) {
		const weatherTypes = {
			0: "night-clear",
			1: "day-sunny",
			2: "night-alt-cloudy",
			3: "day-cloudy",
			5: "fog",
			6: "fog",
			7: "cloudy",
			8: "cloud",
			9: "night-sprinkle",
			10: "day-sprinkle",
			11: "raindrops",
			12: "sprinkle",
			13: "night-alt-showers",
			14: "day-showers",
			15: "rain",
			16: "night-alt-sleet",
			17: "day-sleet",
			18: "sleet",
			19: "night-alt-hail",
			20: "day-hail",
			21: "hail",
			22: "night-alt-snow",
			23: "day-snow",
			24: "snow",
			25: "night-alt-snow",
			26: "day-snow",
			27: "snow",
			28: "night-alt-thunderstorm",
			29: "day-thunderstorm",
			30: "thunderstorm"
		};

		return weatherTypes[weatherType] || null;
	}

}

export default UkMetOfficeDataHubProvider;
