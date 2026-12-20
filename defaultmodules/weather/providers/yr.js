import Log from "logger";
import { formatTimezoneOffset, getDateString, validateCoordinates } from "../provider-utils.js";
import WeatherProvider from "../weatherprovider.js";
import HTTPFetcher from "../../../js/http_fetcher.mjs";

/**
 * Weather provider for Yr.no (Norwegian Meteorological Institute).
 * Terms of service: https://developer.yr.no/doc/TermsOfService/
 *
 * Note: Minimum update interval is 10 minutes (600000 ms) per API terms.
 */
class YrProvider extends WeatherProvider {

	/**
	 * Creates a Yr.no provider.
	 * @param {object} config The provider configuration.
	 */
	constructor (config) {
		super();
		this.config = {
			apiBase: "https://api.met.no/weatherapi",
			forecastApiVersion: "2.0",
			sunriseApiVersion: "3.0",
			altitude: 0,
			lat: 0,
			lon: 0,
			currentForecastHours: 1, // 1, 6 or 12
			type: "current",
			updateInterval: 10 * 60 * 1000, // 10 minutes minimum
			...config
		};

		// Enforce 10 minute minimum per API terms
		if (this.config.updateInterval < 600000) {
			Log.warn("[yr] Minimum update interval is 10 minutes (600000 ms). Adjusting configuration.");
			this.config.updateInterval = 600000;
		}

		this.fetcher = null; // yr manages its own fetcher with If-Modified-Since caching
		// Cache for sunrise/sunset data
		this.stellarData = null;
		this.stellarDataDate = null;

		// Cache for weather data (If-Modified-Since support)
		this.weatherCache = {
			data: null,
			lastModified: null,
			expires: null
		};
	}

	/**
	 * Validates configuration and initializes stellar and forecast fetchers.
	 * @returns {Promise<void>}
	 */
	async initialize () {
		// Yr.no requires max 4 decimal places
		validateCoordinates(this.config, 4);
		await this.#fetchStellarData();
		this.#initializeFetcher();
	}

	/**
	 * Fetches and caches sunrise and sunset data for the configured location.
	 * @returns {Promise<void>}
	 */
	async #fetchStellarData () {
		const today = getDateString(new Date());

		// Check if we already have today's data
		if (this.stellarDataDate === today && this.stellarData) {
			return;
		}

		const url = this.#getSunriseUrl();

		try {
			const controller = new AbortController();
			const timeoutId = setTimeout(() => controller.abort(), 10000);

			const response = await fetch(url, {
				headers: {
					"User-Agent": "MagicMirror",
					Accept: "application/json"
				},
				signal: controller.signal
			});

			clearTimeout(timeoutId);

			if (!response.ok) {
				Log.warn(`[yr] Could not fetch stellar data: HTTP ${response.status}`);
				this.stellarDataDate = today;
			} else {
				// Parse and store the stellar data
				const data = await response.json();
				// Transform single-day response into array format expected by #getStellarInfoForDate
				if (data && data.properties) {
					this.stellarData = [
						{
							// The requested local date (YYYY-MM-DD). when.interval[0] is the UTC start of the
							// solar day, which falls on the previous date for locations east of Greenwich.
							date: today,
							sunrise: data.properties.sunrise,
							sunset: data.properties.sunset
						}
					];
				}
				this.stellarDataDate = today;
			}
		} catch (error) {
			Log.warn("[yr] Failed to fetch stellar data:", error);
		}
	}

	/**
	 * Initializes the forecast fetcher and response handlers.
	 * @returns {void}
	 */
	#initializeFetcher () {
		const url = this.#getForecastUrl();

		const headers = {
			"User-Agent": "MagicMirror",
			Accept: "application/json"
		};

		// Add If-Modified-Since header if we have cached data
		if (this.weatherCache.lastModified) {
			headers["If-Modified-Since"] = this.weatherCache.lastModified;
		}

		this.fetcher = new HTTPFetcher({
			url,
			reloadInterval: this.config.updateInterval,
			headers,
			logContext: "weatherprovider.yr"
		});

		this.fetcher.on("response", async (response) => {
			try {
				// Handle 304 Not Modified - use cached data
				if (response.status === 304) {
					Log.log("[yr] Data not modified, using cache");
					if (this.weatherCache.data) {
						this.#handleResponse(this.weatherCache.data, true);
					}
					return;
				}

				const data = await response.json();

				// Store cache headers
				const lastModified = response.headers.get("Last-Modified");
				const expires = response.headers.get("Expires");

				if (lastModified) {
					this.weatherCache.lastModified = lastModified;
				}
				if (expires) {
					this.weatherCache.expires = expires;
				}
				this.weatherCache.data = data;

				// Update headers for next request
				if (lastModified && this.fetcher) {
					this.fetcher.customHeaders["If-Modified-Since"] = lastModified;
				}

				this.#handleResponse(data, false);
			} catch (error) {
				Log.error("[yr] Failed to parse JSON:", error);
				if (this.onErrorCallback) {
					this.onErrorCallback({
						message: "Failed to parse API response",
						translationKey: "MODULE_ERROR_UNSPECIFIED"
					});
				}
			}
		});

		this.fetcher.on("error", (errorInfo) => {
			if (this.onErrorCallback) {
				this.onErrorCallback(errorInfo);
			}
		});
	}

	/**
	 * Processes fresh or cached Yr.no forecast data.
	 * @param {object} data The Yr.no API response.
	 * @param {boolean} [fromCache] Whether the data came from the local cache.
	 * @returns {Promise<void>}
	 */
	async #handleResponse (data, fromCache = false) {
		try {
			if (!data.properties || !data.properties.timeseries) {
				throw new Error("Invalid weather data");
			}

			// Refresh stellar data if needed (new day or using cached weather data)
			if (fromCache) {
				await this.#fetchStellarData();
			}

			let weatherData;

			switch (this.config.type) {
				case "current":
					weatherData = this.#generateCurrentWeather(data);
					break;
				case "forecast":
				case "daily":
					weatherData = this.#generateForecast(data);
					break;
				case "hourly":
					weatherData = this.#generateHourly(data);
					break;
				default:
					throw new Error(`Unknown weather type: ${this.config.type}`);
			}

			if (this.onDataCallback) {
				this.onDataCallback(weatherData);
			}
		} catch (error) {
			Log.error("[yr] Error processing weather data:", error);
			if (this.onErrorCallback) {
				this.onErrorCallback({
					message: error.message,
					translationKey: "MODULE_ERROR_UNSPECIFIED"
				});
			}
		}
	}

	/**
	 * Converts Yr.no data into the current weather object.
	 * @param {object} data The Yr.no API response.
	 * @returns {object} The normalized current weather object.
	 */
	#generateCurrentWeather (data) {
		const now = new Date();
		const timeseries = data.properties.timeseries;

		// Find closest forecast in the past
		let forecast = timeseries[0];
		let closestDiff = Math.abs(now - new Date(forecast.time));

		for (const entry of timeseries) {
			const entryTime = new Date(entry.time);
			const diff = now - entryTime;

			if (diff > 0 && diff < closestDiff) {
				closestDiff = diff;
				forecast = entry;
			}
		}

		const forecastXHours = this.#getForecastForXHours(forecast.data);
		const stellarInfo = this.#getStellarInfoForDate(new Date(forecast.time));

		const current = {};
		current.date = new Date(forecast.time);
		current.temperature = forecast.data.instant.details.air_temperature;
		current.windSpeed = forecast.data.instant.details.wind_speed;
		current.windFromDirection = forecast.data.instant.details.wind_from_direction;
		current.humidity = forecast.data.instant.details.relative_humidity;
		current.weatherType = this.#convertWeatherType(
			forecastXHours.summary?.symbol_code,
			stellarInfo ? this.#isDayTime(current.date, stellarInfo) : true
		);
		current.precipitationAmount = forecastXHours.details?.precipitation_amount;
		current.precipitationProbability = forecastXHours.details?.probability_of_precipitation;
		current.minTemperature = forecastXHours.details?.air_temperature_min;
		current.maxTemperature = forecastXHours.details?.air_temperature_max;

		if (stellarInfo) {
			current.sunrise = new Date(stellarInfo.sunrise.time);
			current.sunset = new Date(stellarInfo.sunset.time);
		}

		return current;
	}

	/**
	 * Converts Yr.no time series data into daily weather objects.
	 * @param {object} data The Yr.no API response.
	 * @returns {object[]} Normalized daily weather objects.
	 */
	#generateForecast (data) {
		const timeseries = data.properties.timeseries;
		const dailyData = new Map();

		// Collect all data points for each day
		for (const entry of timeseries) {
			const date = new Date(entry.time);
			const dateStr = getDateString(date);

			if (!dailyData.has(dateStr)) {
				dailyData.set(dateStr, {
					date: date,
					temps: [],
					precip: [],
					precipProb: [],
					symbols: []
				});
			}

			const dayData = dailyData.get(dateStr);

			// Collect temperature from instant data
			if (entry.data.instant?.details?.air_temperature !== undefined) {
				dayData.temps.push(entry.data.instant.details.air_temperature);
			}

			// Collect data from forecast periods (prefer longer periods to avoid double-counting)
			const forecast = entry.data.next_12_hours || entry.data.next_6_hours || entry.data.next_1_hours;
			if (forecast) {
				if (forecast.details?.precipitation_amount !== undefined) {
					dayData.precip.push(forecast.details.precipitation_amount);
				}
				if (forecast.details?.probability_of_precipitation !== undefined) {
					dayData.precipProb.push(forecast.details.probability_of_precipitation);
				}
				if (forecast.summary?.symbol_code) {
					dayData.symbols.push(forecast.summary.symbol_code);
				}
			}
		}

		// Convert collected data to forecast objects
		const days = [];
		for (const data of dailyData.values()) {
			const stellarInfo = this.#getStellarInfoForDate(data.date);

			const dayData = {
				date: data.date,
				minTemperature: data.temps.length > 0 ? Math.min(...data.temps) : null,
				maxTemperature: data.temps.length > 0 ? Math.max(...data.temps) : null,
				precipitationAmount: data.precip.length > 0 ? Math.max(...data.precip) : null,
				precipitationProbability: data.precipProb.length > 0 ? Math.max(...data.precipProb) : null,
				weatherType: data.symbols.length > 0 ? this.#convertWeatherType(data.symbols[0], true) : null
			};

			if (stellarInfo) {
				dayData.sunrise = new Date(stellarInfo.sunrise.time);
				dayData.sunset = new Date(stellarInfo.sunset.time);
			}

			days.push(dayData);
		}

		// Sort by date to ensure correct order
		return days.sort((a, b) => a.date - b.date);
	}

	/**
	 * Converts Yr.no time series data into hourly weather objects.
	 * @param {object} data The Yr.no API response.
	 * @returns {object[]} Normalized hourly weather objects.
	 */
	#generateHourly (data) {
		const hours = [];
		const timeseries = data.properties.timeseries;

		for (const entry of timeseries) {
			const forecast1h = entry.data.next_1_hours;
			if (!forecast1h) continue;

			const date = new Date(entry.time);
			const stellarInfo = this.#getStellarInfoForDate(date);

			const hourly = {
				date: date,
				temperature: entry.data.instant.details.air_temperature,
				windSpeed: entry.data.instant.details.wind_speed,
				windFromDirection: entry.data.instant.details.wind_from_direction,
				humidity: entry.data.instant.details.relative_humidity,
				precipitationAmount: forecast1h.details?.precipitation_amount,
				precipitationProbability: forecast1h.details?.probability_of_precipitation,
				weatherType: this.#convertWeatherType(
					forecast1h.summary?.symbol_code,
					stellarInfo ? this.#isDayTime(date, stellarInfo) : true
				)
			};

			hours.push(hourly);
		}

		return hours;
	}

	/**
	 * Selects the forecast period configured for current weather.
	 * @param {object} data The forecast period data.
	 * @returns {object} The selected forecast period.
	 */
	#getForecastForXHours (data) {
		const hours = this.config.currentForecastHours;

		if (hours === 12 && data.next_12_hours) {
			return data.next_12_hours;
		} else if (hours === 6 && data.next_6_hours) {
			return data.next_6_hours;
		} else if (data.next_1_hours) {
			return data.next_1_hours;
		}

		return data.next_6_hours || data.next_12_hours || data.next_1_hours || {};
	}

	/**
	 * Finds cached sunrise and sunset data for a date.
	 * @param {Date} date The date to find.
	 * @returns {object|null} Cached stellar information, if available.
	 */
	#getStellarInfoForDate (date) {
		if (!this.stellarData) return null;

		const dateStr = getDateString(date);

		for (const day of this.stellarData) {
			const dayDate = day.date.split("T")[0];
			if (dayDate === dateStr) {
				return day;
			}
		}

		return null;
	}

	/**
	 * Checks whether a date is between sunrise and sunset.
	 * @param {Date} date The date and time to check.
	 * @param {object} stellarInfo Sunrise and sunset information.
	 * @returns {boolean} True when the time is daytime.
	 */
	#isDayTime (date, stellarInfo) {
		if (!stellarInfo || !stellarInfo.sunrise || !stellarInfo.sunset) {
			return true;
		}

		const sunrise = new Date(stellarInfo.sunrise.time);
		const sunset = new Date(stellarInfo.sunset.time);

		return date >= sunrise && date < sunset;
	}

	/**
	 * Converts a Yr.no symbol code into a MagicMirror weather type.
	 * @param {string} symbolCode The Yr.no weather symbol code.
	 * @param {boolean} isDayTime Whether the weather time is daytime.
	 * @returns {string|null} The normalized MagicMirror weather type.
	 */
	#convertWeatherType (symbolCode, isDayTime) {
		if (!symbolCode) return null;

		// Yr.no uses symbol codes like "clearsky_day", "partlycloudy_night", etc.
		const symbol = symbolCode.replace(/_day|_night/g, "");

		const mappings = {
			clearsky: isDayTime ? "day-sunny" : "night-clear",
			fair: isDayTime ? "day-sunny" : "night-clear",
			partlycloudy: isDayTime ? "day-cloudy" : "night-cloudy",
			cloudy: "cloudy",
			fog: "fog",
			lightrainshowers: isDayTime ? "day-showers" : "night-showers",
			rainshowers: isDayTime ? "showers" : "night-showers",
			heavyrainshowers: isDayTime ? "day-rain" : "night-rain",
			lightrain: isDayTime ? "day-sprinkle" : "night-sprinkle",
			rain: isDayTime ? "rain" : "night-rain",
			heavyrain: isDayTime ? "rain" : "night-rain",
			lightsleetshowers: isDayTime ? "day-sleet" : "night-sleet",
			sleetshowers: isDayTime ? "sleet" : "night-sleet",
			heavysleetshowers: isDayTime ? "sleet" : "night-sleet",
			lightsleet: isDayTime ? "day-sleet" : "night-sleet",
			sleet: "sleet",
			heavysleet: "sleet",
			lightsnowshowers: isDayTime ? "day-snow" : "night-snow",
			snowshowers: isDayTime ? "snow" : "night-snow",
			heavysnowshowers: isDayTime ? "snow" : "night-snow",
			lightsnow: isDayTime ? "day-snow" : "night-snow",
			snow: "snow",
			heavysnow: "snow",
			lightrainandthunder: isDayTime ? "day-thunderstorm" : "night-thunderstorm",
			rainandthunder: isDayTime ? "thunderstorm" : "night-thunderstorm",
			heavyrainandthunder: isDayTime ? "thunderstorm" : "night-thunderstorm",
			lightsleetandthunder: isDayTime ? "day-sleet-storm" : "night-sleet-storm",
			sleetandthunder: isDayTime ? "day-sleet-storm" : "night-sleet-storm",
			heavysleetandthunder: isDayTime ? "day-sleet-storm" : "night-sleet-storm",
			lightsnowandthunder: isDayTime ? "day-snow-thunderstorm" : "night-snow-thunderstorm",
			snowandthunder: isDayTime ? "day-snow-thunderstorm" : "night-snow-thunderstorm",
			heavysnowandthunder: isDayTime ? "day-snow-thunderstorm" : "night-snow-thunderstorm"
		};

		return mappings[symbol] || null;
	}

	/**
	 * Builds the Yr.no location forecast URL.
	 * @returns {string} The forecast URL.
	 */
	#getForecastUrl () {
		const { lat, lon, altitude } = this.config;
		return `${this.config.apiBase}/locationforecast/${this.config.forecastApiVersion}/complete?altitude=${altitude}&lat=${lat}&lon=${lon}`;
	}

	/**
	 * Builds the Yr.no sunrise and sunset URL.
	 * @returns {string} The sunrise and sunset URL.
	 */
	#getSunriseUrl () {
		const { lat, lon } = this.config;
		const today = getDateString(new Date());
		const offset = formatTimezoneOffset(-new Date().getTimezoneOffset());
		return `${this.config.apiBase}/sunrise/${this.config.sunriseApiVersion}/sun?lat=${lat}&lon=${lon}&date=${today}&offset=${offset}`;
	}
}

export default YrProvider;
