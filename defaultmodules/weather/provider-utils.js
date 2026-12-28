/**
 * Shared utility functions for weather providers
 */

import { getTimes } from "suncalc";

/**
 * Convert OpenWeatherMap icon codes to internal weather types
 * @param {string} weatherType - OpenWeatherMap icon code (e.g., "01d", "02n")
 * @returns {string|null} Internal weather type
 */
const convertWeatherType = (weatherType) => {
	const weatherTypes = {
		"01d": "day-sunny",
		"02d": "day-cloudy",
		"03d": "cloudy",
		"04d": "cloudy-windy",
		"09d": "showers",
		"10d": "rain",
		"11d": "thunderstorm",
		"13d": "snow",
		"50d": "fog",
		"01n": "night-clear",
		"02n": "night-cloudy",
		"03n": "night-cloudy",
		"04n": "night-cloudy",
		"09n": "night-showers",
		"10n": "night-rain",
		"11n": "night-thunderstorm",
		"13n": "night-snow",
		"50n": "night-alt-cloudy-windy"
	};

	return weatherTypes.hasOwnProperty(weatherType) ? weatherTypes[weatherType] : null;
};

/**
 * Apply timezone offset to a date
 * @param {Date} date - The date to apply offset to
 * @param {number} offsetMinutes - Timezone offset in minutes
 * @returns {Date} Date with applied offset
 */
const applyTimezoneOffset = (date, offsetMinutes) => {
	const utcTime = date.getTime() + (date.getTimezoneOffset() * 60000);
	return new Date(utcTime + (offsetMinutes * 60000));
};

/**
 * Get sunrise and sunset times for a given date and location
 * @param {Date} date - The date to calculate for
 * @param {number} lat - Latitude
 * @param {number} lon - Longitude
 * @returns {object} Object with sunrise and sunset Date objects (null when the sun does not rise or set that day),
 * and alwaysUp / alwaysDown flags for polar day / polar night
 */
const getSunTimes = (date, lat, lon) => {
	const sunTimes = getTimes(date, lat, lon);
	return {
		sunrise: sunTimes.sunrise,
		sunset: sunTimes.sunset,
		alwaysUp: sunTimes.alwaysUp === true,
		alwaysDown: sunTimes.alwaysDown === true
	};
};

/**
 * Check if a given time is during daylight hours
 * @param {Date} date - The date/time to check
 * @param {Date} sunrise - Sunrise time
 * @param {Date} sunset - Sunset time
 * @param {boolean} [alwaysDown] - True when the sun does not rise at all that day (polar night)
 * @returns {boolean} True if during daylight hours
 */
const isDayTime = (date, sunrise, sunset, alwaysDown = false) => {
	if (alwaysDown) {
		return false; // Polar night: no sunrise and no sunset, but no daylight either
	}
	if (!sunrise || !sunset) {
		return true; // Default to day if times unavailable
	}
	return date >= sunrise && date < sunset;
};

/**
 * Format timezone offset as string (e.g., "+01:00", "-05:30")
 * @param {number} offsetMinutes - Timezone offset in minutes (use -new Date().getTimezoneOffset() for local)
 * @returns {string} Formatted offset string
 */
const formatTimezoneOffset = (offsetMinutes) => {
	const hours = Math.floor(Math.abs(offsetMinutes) / 60);
	const minutes = Math.abs(offsetMinutes) % 60;
	const sign = offsetMinutes >= 0 ? "+" : "-";
	return `${sign}${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
};

/**
 * Get date string in YYYY-MM-DD format (local time)
 * @param {Date} date - The date to format
 * @returns {string} Date string in YYYY-MM-DD format
 */
const getDateString = (date) => {
	const year = date.getFullYear();
	const month = String(date.getMonth() + 1).padStart(2, "0");
	const day = String(date.getDate()).padStart(2, "0");
	return `${year}-${month}-${day}`;
};

/**
 * Convert wind speed from km/h to m/s
 * @param {number} kmh - Wind speed in km/h
 * @returns {number} Wind speed in m/s
 */
const convertKmhToMs = (kmh) => {
	return kmh / 3.6;
};

/**
 * Convert cardinal wind direction string to degrees
 * @param {string} direction - Cardinal direction (e.g., "N", "NNE", "SW")
 * @returns {number|null} Direction in degrees (0-360) or null if unknown
 */
const cardinalToDegrees = (direction) => {
	const directions = {
		N: 0,
		NNE: 22.5,
		NE: 45,
		ENE: 67.5,
		E: 90,
		ESE: 112.5,
		SE: 135,
		SSE: 157.5,
		S: 180,
		SSW: 202.5,
		SW: 225,
		WSW: 247.5,
		W: 270,
		WNW: 292.5,
		NW: 315,
		NNW: 337.5
	};
	const normalized = typeof direction === "string" ? direction.trim().toUpperCase() : direction;
	return Object.hasOwn(directions, normalized) ? directions[normalized] : null;
};

/**
 * Validate and round coordinates in the configuration object
 * @param {object} config - Configuration object with lat/lon properties, updated in place
 * @param {number} [maxDecimals] - Maximum decimal places
 * @throws {Error} If coordinates are not finite numbers or are outside valid ranges
 */
const validateAndRoundCoordinates = (config, maxDecimals = 4) => {
	if (!Number.isFinite(config.lat) || !Number.isFinite(config.lon)
	  || config.lat < -90 || config.lat > 90 || config.lon < -180 || config.lon > 180) {
		throw new Error("Latitude must be a number between -90 and 90 and longitude between -180 and 180");
	}

	// toFixed returns a string; keep coordinates as numbers.
	config.lat = Number(config.lat.toFixed(maxDecimals));
	config.lon = Number(config.lon.toFixed(maxDecimals));
};

export {
	convertWeatherType,
	applyTimezoneOffset,
	getSunTimes,
	isDayTime,
	formatTimezoneOffset,
	getDateString,
	convertKmhToMs,
	cardinalToDegrees,
	validateAndRoundCoordinates
};
