import en from './en.json'
import uk from './uk.json'

export type Key = keyof typeof en
export type Lang = 'en' | 'uk'

export const languages: Record<Lang, string> = { en: 'English', uk: 'Українська' }

const texts: Record<Lang, Record<Key, string>> = { en, uk }
const storageKey = 'truelogic.lang'
const inBrowser = typeof document !== 'undefined'

function initial(): Lang {
  if (!inBrowser) return 'en'
  try {
    const saved = localStorage.getItem(storageKey)
    if (saved && Object.hasOwn(languages, saved)) return saved as Lang
  } catch {
    // storage is blocked
  }
  return navigator.language.startsWith('uk') ? 'uk' : 'en'
}

const start = initial()
if (inBrowser) document.documentElement.lang = start
let lang = $state(start)

export const i18n = {
  get lang() {
    return lang
  },
  set lang(next: Lang) {
    lang = next
    if (!inBrowser) return
    document.documentElement.lang = next
    try {
      localStorage.setItem(storageKey, next)
    } catch {
      // storage is blocked or full
    }
  },
}

export const has = (key: string): key is Key => Object.hasOwn(en, key)

export const t = (key: Key, params: Record<string, string | number> = {}): string =>
  texts[lang][key].replace(/\{(\w+)\}/g, (placeholder, name) => String(params[name] ?? placeholder))
