const translations = {
	en: "translations/en.json", // English
	af: "translations/af.json", // Afrikaans
	ar: "translations/ar.json", // Arabic
	az: "translations/az.json", // Azerbaijani
	bg: "translations/bg.json", // Bulgarian
	ca: "translations/ca.json", // Catalan
	cs: "translations/cs.json", // Czech
	cv: "translations/cv.json", // Chuvash
	cy: "translations/cy.json", // Welsh (Cymraeg)
	da: "translations/da.json", // Danish
	de: "translations/de.json", // German
	el: "translations/el.json", // Greek
	eo: "translations/eo.json", // Esperanto
	es: "translations/es.json", // Spanish
	et: "translations/et.json", // Estonian
	fa: "translations/fa.json", // Persian
	fi: "translations/fi.json", // Suomi
	fr: "translations/fr.json", // French
	fy: "translations/fy.json", // Frysk
	gl: "translations/gl.json", // Galego
	gu: "translations/gu.json", // Gujarati
	he: "translations/he.json", // Hebrew
	hi: "translations/hi.json", // Hindi
	hr: "translations/hr.json", // Croatian
	hu: "translations/hu.json", // Hungarian
	id: "translations/id.json", // Indonesian
	is: "translations/is.json", // Icelandic
	it: "translations/it.json", // Italian
	ja: "translations/ja.json", // Japanese
	ko: "translations/ko.json", // Korean
	lt: "translations/lt.json", // Lithuanian
	"ms-my": "translations/ms-my.json", // Malay
	nb: "translations/nb.json", // Norsk bokmål
	nl: "translations/nl.json", // Dutch
	nn: "translations/nn.json", // Norsk nynorsk
	pl: "translations/pl.json", // Polish
	pt: "translations/pt.json", // Português
	"pt-br": "translations/pt-br.json", // Português Brasileiro
	ro: "translations/ro.json", // Romanian
	ru: "translations/ru.json", // Russian
	sk: "translations/sk.json", // Slovak
	sv: "translations/sv.json", // Svenska
	th: "translations/th.json", // Thai
	tlh: "translations/tlh.json", // Klingon
	tr: "translations/tr.json", // Turkish
	uk: "translations/uk.json", // Ukrainian
	vi: "translations/vi.json", // Vietnamese
	"zh-cn": "translations/zh-cn.json", // Simplified Chinese
	"zh-tw": "translations/zh-tw.json" // Traditional Chinese
};

globalThis.translations = translations;

if (typeof module !== "undefined") {
	module.exports = translations;
}
