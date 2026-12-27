import AbstractSource from './abstract.js'
import { isTorrentResult } from './contract.js'
import { acceptRelease, buildKnown, norm, parseRelease } from './match.js'
import { parseNyaaRss } from './nyaa-rss.js'

const LANGS = ['multi', 'multisub', 'multisubs', 'multiple', 'english', 'eng', 'spanish', 'spa', 'esp', 'latino', 'castellano']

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

  _queryTitles (options = {}) {
    const titles = Array.isArray(options?.titles) ? options.titles : []
    const media = options?.media
    const t = media?.title || {}
    const synonyms = Array.isArray(media?.synonyms) ? media.synonyms : []
    const seen = new Set()
    const out = []
    for (const raw of [...titles, t.romaji, t.english, ...synonyms]) {
      const c = clean(raw)
      const n = norm(c)
      if (n.length < 4 || seen.has(n)) continue
      seen.add(n)
      out.push(c)
    }
    return out.slice(0, this.maxTitles)
  }

  async _search (query, category = this.category) {
    const res = await fetch(
      `${this.url}/?page=rss&q=${encodeURIComponent(query)}&c=${category}&f=0&s=seeders&o=desc`
    )
    if (!res?.ok) return []

    return parseNyaaRss(await res.text())
      .map(({ raw, anime, ...result }) => result)
  }

  async _find (options, mode, ep) {
    const titles = this._queryTitles(options)
    if (!titles.length) return []
    const known = buildKnown({ ...(options || {}), titles })
    const q = `(${titles.map(t => `"${t}"`).join('|')})`
    const query = [q, ep].filter(Boolean).join(' ')

    const categories = this.category === '0_0' ? ['0_0'] : [this.category, '0_0']
    for (const category of categories) {
      const rows = await this._search(query, category).catch(() => [])
      const unique = new Map()
      for (const r of rows) if (!unique.has(r.hash)) unique.set(r.hash, r)

      const matches = [...unique.values()]
        .filter(r => acceptRelease(parseRelease(r.title), options, mode, known, this.strictSeasons))
        .map(r => ({ r, lang: this._isLang(r.title) ? 1 : 0, res: this._score1080(r.title) }))
        .sort((a, b) => (b.res - a.res) || (b.lang - a.lang) || (b.r.seeders - a.r.seeders))
        .map(({ r, lang }) => ({ ...r, type: mode === 'batch' ? 'batch' : (lang ? 'best' : 'alt') }))
        .filter(isTorrentResult)
      if (matches.length) return matches
    }

    return []
  }

  async single (options) {
    const width = Math.max(2, String(options?.episodeCount || '').length)
    const ep = options?.episode != null ? String(options.episode).padStart(width, '0') : ''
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
