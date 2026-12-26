import AbstractSource from './abstract.js'
import { acceptRelease, buildKnown, norm, parseRelease } from './match.js'

const TRACKERS = [
  'http://nyaa.tracker.wf:7777/announce',
  'udp://open.stat.eu:1337/announce',
  'udp://tracker.opentrackr.org:1337/announce',
  'udp://exodus.desync.com:6969/announce'
]

const UNITS = { b: 1, kib: 1024, mib: 1024 ** 2, gib: 1024 ** 3, tib: 1024 ** 4 }
const LANGS = ['multi', 'multisub', 'multisubs', 'multiple', 'english', 'eng', 'spanish', 'spa', 'esp', 'latino', 'castellano']

const decode = (s) => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
  .replace(/&#0?39;/g, "'").replace(/&amp;/g, '&')

const tag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`))
  if (!m) return ''
  return decode(m[1].trim().replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, '$1'))
}

const toBytes = (str) => {
  const m = str.match(/([\d.]+)\s*([KMGT]?i?B)/i)
  return m ? Math.round(parseFloat(m[1]) * (UNITS[m[2].toLowerCase()] || 1)) : 0
}

const clean = (s) => String(s ?? '').replace(/[^\p{L}\p{N}\s'-]/gu, ' ').replace(/\s+/g, ' ').trim()

export default new class Okabe extends AbstractSource {
  url = 'https://sukebei.nyaa.si'
  category = '2_2'
  strictSeasons = true
  maxTitles = 4

  _isLang (title) {
    return new RegExp(`\\b(${LANGS.join('|')})\\b`, 'i').test(title)
  }

  _score1080 (title) {
    if (/\b1080[pi]?\b/i.test(title)) return 2
    if (/\bfhd\b/i.test(title)) return 1
    return 0
  }

  _queryTitles ({ titles = [], media } = {}) {
    const t = media?.title || {}
    const seen = new Set()
    const out = []
    for (const raw of [...titles, t.romaji, t.english, ...(media?.synonyms || [])]) {
      const c = clean(raw)
      const n = norm(c)
      if (n.length < 4 || seen.has(n)) continue
      seen.add(n)
      out.push(c)
    }
    return out.slice(0, this.maxTitles)
  }

  async _search (query) {
    const res = await fetch(
      `${this.url}/?page=rss&q=${encodeURIComponent(query)}&c=${this.category}&f=0&s=seeders&o=desc`
    )
    if (!res?.ok) return []

    const xml = await res.text()
    const items = xml.match(/<item>[\s\S]*?<\/item>/g) || []
    const trackers = TRACKERS.map(t => `&tr=${encodeURIComponent(t)}`).join('')

    return items.map(item => {
      const title = tag(item, 'title')
      const hash = tag(item, 'nyaa:infoHash').toLowerCase()
      return {
        title,
        link: `magnet:?xt=urn:btih:${hash}&dn=${encodeURIComponent(title)}${trackers}`,
        id: Number((tag(item, 'guid').match(/view\/(\d+)/) || [])[1]) || undefined,
        seeders: Number(tag(item, 'nyaa:seeders')) || 0,
        leechers: Number(tag(item, 'nyaa:leechers')) || 0,
        downloads: Number(tag(item, 'nyaa:downloads')) || 0,
        accuracy: 'medium',
        hash,
        size: toBytes(tag(item, 'nyaa:size')),
        date: new Date(tag(item, 'pubDate'))
      }
    }).filter(r => r.hash)
  }

  async _find (options, mode, ep) {
    const titles = this._queryTitles(options)
    if (!titles.length) return []
    const known = buildKnown(options)
    const q = `(${titles.map(t => `"${t}"`).join('|')})`
    const query = [q, ep].filter(Boolean).join(' ')
    const rows = await this._search(query).catch(() => [])

    const unique = new Map()
    for (const r of rows) if (!unique.has(r.hash)) unique.set(r.hash, r)

    return [...unique.values()]
      .filter(r => acceptRelease(parseRelease(r.title), options, mode, known, this.strictSeasons))
      .map(r => ({ r, lang: this._isLang(r.title) ? 1 : 0, res: this._score1080(r.title) }))
      .sort((a, b) => (b.res - a.res) || (b.lang - a.lang) || (b.r.seeders - a.r.seeders))
      .map(({ r, lang }) => ({ ...r, type: mode === 'batch' ? 'batch' : (lang ? 'best' : 'alt') }))
  }

  async single (options) {
    const width = Math.max(2, String(options.episodeCount || '').length)
    const ep = options.episode != null ? String(options.episode).padStart(width, '0') : ''
    return this._find(options, 'single', ep)
  }

  async batch (options) { return this._find(options, 'batch', '') }
  async movie (options) { return this._find(options, 'movie', '') }

  async validate () {
    try {
      return (await fetch(`${this.url}/?page=rss&q=test&c=${this.category}`))?.ok === true
    } catch {
      return false
    }
  }
}()
