import "../translations/translations.js";

/**
 * Load a JSON file via fetch.
 * @param {string} file Path of the file we want to load.
 * @returns {Promise<object>} the translations in the specified file
 */
const loadJSON = async (file) => {
	const baseHref = document.baseURI;
	const url = new URL(file, baseHref);

	try {
		const response = await fetch(url);
		if (!response.ok) {
			throw new Error(`Unexpected response status: ${response.status}`);
		}
		return await response.json();
	} catch {
		Log.error(`Loading json file =${file} failed`);
		return null;
	}
};

/**
 * Find the best available translation for a language: the exact code, or else its base language ("fr-ca" -> "fr").
 * @param {string} language The configured language code.
 * @param {object} translations The available translations, with lowercase language codes as keys.
 * @returns {string|undefined} the matching key in translations, or undefined if there is none
 */
export const findTranslationLanguage = (language, translations) => {
	// The keys are lowercase, but "pt-BR" is a common notation, too
	const code = String(language).toLowerCase();
	return [code, code.split("-")[0]].find((candidate) => Object.hasOwn(translations, candidate));
};

export const Translator = {
	coreTranslations: {},
	coreTranslationsFallback: {},
	translations: {},
	translationsFallback: {},

	/**
	 * Load a translation for a given key for a given module.
	 * @param {Module} module The module to load the translation for.
	 * @param {string} key The key of the text to translate.
	 * @param {object} variables The variables to use within the translation template (optional)
	 * @returns {string} the translated key
	 */
	translate (module, key, variables = {}) {

		/**
		 * Combines template and variables like:
		 * template: "Please wait for {timeToWait} before continuing with {work}."
		 * variables: {timeToWait: "2 hours", work: "painting"}
		 * to: "Please wait for 2 hours before continuing with painting."
		 * @param {string} template Text with placeholder
		 * @param {object} variables Variables for the placeholder
		 * @returns {string} the template filled with the variables
		 */
		const createStringFromTemplate = (template, variables) => {
			if (Object.prototype.toString.call(template) !== "[object String]") {
				return template;
			}
			let templateToUse = template;
			if (variables.fallback && !template.match(new RegExp("{.+}"))) {
				templateToUse = variables.fallback;
			}
			return templateToUse.replace(new RegExp("{([^}]+)}", "g"), (_unused, varName) => {
				return varName in variables ? variables[varName] : `{${varName}}`;
			});
		};

		if (this.translations[module.name] && key in this.translations[module.name]) {
			return createStringFromTemplate(this.translations[module.name][key], variables);
		}

		if (key in this.coreTranslations) {
			return createStringFromTemplate(this.coreTranslations[key], variables);
		}

		if (this.translationsFallback[module.name] && key in this.translationsFallback[module.name]) {
			return createStringFromTemplate(this.translationsFallback[module.name][key], variables);
		}

		if (key in this.coreTranslationsFallback) {
			return createStringFromTemplate(this.coreTranslationsFallback[key], variables);
		}

		return key;
	},

	/**
	 * Load a translation file (json) and remember the data.
	 * @param {Module} module The module to load the translation file for.
	 * @param {string} file Path of the file we want to load.
	 * @param {boolean} isFallback Flag to indicate fallback translations.
	 */
	async load (module, file, isFallback) {
		Log.log(`[translator] ${module.name} - Load translation${isFallback ? " fallback" : ""}: ${file}`);

		if (this.translationsFallback[module.name]) {
			return;
		}

		const json = await loadJSON(module.file(file));
		const property = isFallback ? "translationsFallback" : "translations";
		this[property][module.name] = json;
	},

	/**
	 * Load the core translations.
	 * @param {string} lang The language identifier of the core language.
	 */
	async loadCoreTranslations (lang) {
		const language = findTranslationLanguage(lang, globalThis.translations);
		if (language) {
			Log.log(`[translator] Loading core translation file: ${globalThis.translations[language]}`);
			this.coreTranslations = await loadJSON(globalThis.translations[language]);
		} else {
			Log.log("[translator] Configured language not found in core translations.");
		}

		await this.loadCoreTranslationsFallback();
	},

	/**
	 * Load the core translations' fallback.
	 * The first language defined in translations.js will be used.
	 */
	async loadCoreTranslationsFallback () {
		const first = Object.keys(globalThis.translations)[0];
		if (first) {
			Log.log(`[translator] Loading core translation fallback file: ${globalThis.translations[first]}`);
			this.coreTranslationsFallback = await loadJSON(globalThis.translations[first]);
		}
	}
};
