import AbstractSource from './abstract.js'
import { assertTorrentQuery, isTorrentResult } from './contract.js'
import { acceptRelease, buildKnown, parseRelease } from './match.js'

const TRACKERS = [
  'http://nyaa.tracker.wf:7777/announce',
  'udp://open.stat.eu:1337/announce',
  'udp://tracker.opentrackr.org:1337/announce',
  'udp://exodus.desync.com:6969/announce'
]

const UNITS = { b: 1, kib: 1024, mib: 1024 ** 2, gib: 1024 ** 3, tib: 1024 ** 4 }
const LANGUAGES = ['spanish', 'spa', 'esp', 'latino', 'castellano', 'multi', 'multisub', 'multisubs', 'multiple']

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

export default new class NyaaLatest extends AbstractSource {
    url = 'https://nyaa.si'
  strictSeasons = true

  _isLang (title) {
    return new RegExp(`\\b(${LANGUAGES.join('|')})\\b`, 'i').test(title)
  }

  async _search () {
    const res = await fetch(this.url)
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
        date: new Date(tag(item, 'pubDate')),
        raw: tag(item, 'nyaa:categoryId') === '1_4',
        anime: tag(item, 'nyaa:categoryId').startsWith('1_')
      }
    }).filter(r => r.hash && r.anime)
  }

  async _find (options, mode) {
    assertTorrentQuery(options)
    const known = buildKnown(options)
    if (!known.length) return []

    const results = await this._search().catch(() => [])
    return results
      .filter(r => acceptRelease(parseRelease(r.title), options, mode, known, this.strictSeasons))
      .map((r, i) => ({
        r,
        i,
        es: this._isLang(r.title),
        res: !!options.resolution && r.title.includes(options.resolution)
      }))
      .sort((a, b) =>
        (b.es - a.es) || (a.r.raw - b.r.raw) || (b.res - a.res) || (a.i - b.i)
      )
      .map(({ r, es }) => {
        const { raw, anime, ...result } = r
        return { ...result, type: mode === 'batch' ? 'batch' : (es ? 'best' : 'alt') }
      })
      .filter(isTorrentResult)
  }

  async single (options) {
    return this._find(options, 'single')
  }

  async batch (options) { return this._find(options, 'batch') }

  async movie (options) { return this._find(options, 'movie') }

  async validate () {
    try {
      return (await fetch(this.url))?.ok === true
    } catch {
      return false
    }
  }
}()
