/**
 * Spoken-language hint normalisation (client + server safe, no Node imports).
 * Accepts ISO codes (en, cs, ru, pt-br…), common language names in English, Czech and
 * Russian ("english", "czech", "русский"…), and codes typed on a Russian keyboard layout
 * ("кг" for "ru"). Returns '' for auto/empty, a lower-case code, or null when unrecognised.
 */

const NAMES: Record<string, string> = {
  // English names
  english: 'en',
  czech: 'cs',
  russian: 'ru',
  german: 'de',
  spanish: 'es',
  french: 'fr',
  italian: 'it',
  portuguese: 'pt',
  polish: 'pl',
  ukrainian: 'uk',
  turkish: 'tr',
  japanese: 'ja',
  korean: 'ko',
  chinese: 'zh',
  arabic: 'ar',
  hindi: 'hi',
  dutch: 'nl',
  swedish: 'sv',
  norwegian: 'no',
  danish: 'da',
  finnish: 'fi',
  greek: 'el',
  hebrew: 'he',
  romanian: 'ro',
  hungarian: 'hu',
  bulgarian: 'bg',
  serbian: 'sr',
  croatian: 'hr',
  slovak: 'sk',
  slovene: 'sl',
  slovenian: 'sl',
  belarusian: 'be',
  kazakh: 'kk',
  vietnamese: 'vi',
  thai: 'th',
  indonesian: 'id',
  malay: 'ms',
  // Czech names
  čeština: 'cs',
  cestina: 'cs',
  angličtina: 'en',
  anglictina: 'en',
  ruština: 'ru',
  rustina: 'ru',
  němčina: 'de',
  nemcina: 'de',
  // Russian names (full and short)
  английский: 'en',
  англ: 'en',
  чешский: 'cs',
  чеш: 'cs',
  чехия: 'cs',
  русский: 'ru',
  рус: 'ru',
  россия: 'ru',
  украинский: 'uk',
  укр: 'uk',
  немецкий: 'de',
  нем: 'de',
  польский: 'pl',
  поль: 'pl',
  испанский: 'es',
  французский: 'fr',
  итальянский: 'it',
  португальский: 'pt',
  турецкий: 'tr',
  японский: 'ja',
  корейский: 'ko',
  китайский: 'zh',
  арабский: 'ar',
  словацкий: 'sk',
  нидерландский: 'nl',
  шведский: 'sv',
}

/** Russian keyboard layout → Latin key (so "кг" becomes "ru", "сы" becomes "cs"). */
const RU_LAYOUT: Record<string, string> = {
  й: 'q', ц: 'w', у: 'e', к: 'r', е: 't', н: 'y', г: 'u', ш: 'i', щ: 'o', з: 'p',
  х: '[', ъ: ']', ф: 'a', ы: 's', в: 'd', а: 'f', п: 'g', р: 'h', о: 'j', л: 'k',
  д: 'l', ж: ';', э: "'", я: 'z', ч: 'x', с: 'c', м: 'v', и: 'b', т: 'n', ь: 'm',
  б: ',', ю: '.',
}

const CODE_RE = /^[a-z]{2,3}(-[a-z0-9]{2,4})?$/

export function normalizeLanguageInput(raw: unknown): string | null {
  if (typeof raw !== 'string') return ''
  const cleaned = raw.trim().toLowerCase().replace(/[._]/g, '-').replace(/\s+/g, ' ')
  if (!cleaned) return ''
  if (cleaned === 'auto' || cleaned === 'авто' || cleaned === 'automatic' || cleaned === 'automatically') return ''
  const named = NAMES[cleaned]
  if (named) return named
  if (CODE_RE.test(cleaned)) return cleaned
  // All-Cyrillic input: translate from the Russian keyboard layout and retry as a code.
  if (/^[а-яё]+$/.test(cleaned)) {
    const latin = [...cleaned].map((ch) => RU_LAYOUT[ch] ?? '').join('')
    if (latin && CODE_RE.test(latin)) return latin
  }
  return null
}
