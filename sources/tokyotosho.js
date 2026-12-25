import AbstractSource from './abstract.js'
import {
  acceptRelease, buildKnown, extractRssItems, fetchWithTimeout, languageMetadata,
  magnetMatchesHash, norm, normalizeHash, parseRelease, validDate
} from './match.js'

const UNITS = { b: 1, kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3, tb: 1024 ** 4 }

const decode = (s) => s.replace(/&(#x[\da-f]+|#\d+|lt|gt|quot|apos|amp);/gi, (entity, value) => {
  if (value === 'lt') return '<'
  if (value === 'gt') return '>'
  if (value === 'quot') return '"'
  if (value === 'apos') return "'"
  if (value === 'amp') return '&'
  const code = value[1].toLowerCase() === 'x'
    ? parseInt(value.slice(2), 16)
    : parseInt(value.slice(1), 10)
  return Number.isInteger(code) && code >= 0 && code <= 0x10ffff
    ? String.fromCodePoint(code)
    : entity
})

// Extrae el contenido de una etiqueta del XML (sin DOMParser: en un Web Worker no existe).
const tag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`))
  if (!m) return ''
  return decode(m[1].trim().replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, '$1'))
}

const clean = (s) => String(s ?? '').replace(/[^\p{L}\p{N}\s'-]/gu, ' ').replace(/\s+/g, ' ').trim()

// "442.37MB" -> bytes
const toBytes = (str) => {
  const m = str.match(/([\d.]+)\s*([KMGT]?B)/i)
  if (!m) return 0
  const value = Number(m[1]) * (UNITS[m[2].toLowerCase()] || 1)
  return Number.isFinite(value) && value >= 0 ? Math.round(value) : 0
}

export default new class TokyoToshokan extends AbstractSource {
  url = 'https://www.tokyotosho.info'

  // El feed mezcla categorías (incluido manga hentai), así que se filtra aquí.
  categories = ['anime', 'batch', 'non-english']

  // Indicadores nominales de español usados para priorizar, no verificación del contenido.
  // Déjalo vacío ([]) para desactivar el orden por idioma.
  languages = ['spanish', 'spa', 'esp', 'latino', 'latam', 'castellano', 'español']

  // true: una secuela sin marcador de temporada solo se acepta con numeración absoluta.
  strictSeasons = true

  maxTitles = 4 // una petición por título

  _isLang (title) {
    const metadata = languageMetadata(title)
    return metadata.language_hints.includes('es')
  }

  // Títulos para la búsqueda: sin duplicados y sin los muy cortos.
  _queryTitles ({ titles = [], media } = {}) {
    const t = media?.title || {}
    const seen = new Set()
    const out = []
    for (const raw of [...titles, t.romaji, t.english, t.native, ...(media?.synonyms || [])]) {
      const c = clean(raw)
      const n = norm(c)
      if (n.length < 4 || seen.has(n)) continue
      seen.add(n)
      out.push(c)
    }
    return out.slice(0, this.maxTitles)
  }

  async _search (terms) {
    const res = await fetchWithTimeout(`${this.url}/rss.php?terms=${encodeURIComponent(terms)}`)
    if (!res.ok) {
      console.warn(`[Tokyo Toshokan] RSS request failed with HTTP ${res.status}`)
      return []
    }

    const xml = await res.text()
    const items = extractRssItems(xml)
    if (!items) {
      console.warn('[Tokyo Toshokan] RSS response was empty or invalid XML')
      return []
    }

    return items.map(item => {
      const desc = tag(item, 'description')
      const magnet = (desc.match(/magnet:\?[^"'\s<]+/) || [])[0] || ''
      const hash = normalizeHash((magnet.match(/btih:([A-Za-z0-9]+)/i) || [])[1] || '')
      const date = validDate(tag(item, 'pubDate'))
      if (!hash || !date || !magnetMatchesHash(magnet, hash)) return null
      return {
        title: tag(item, 'title'),
        category: tag(item, 'category').toLowerCase(),
        link: magnet,
        id: Number((tag(item, 'guid').match(/id=(\d+)/) || [])[1]) || undefined,
        seeders: 0, // este feed no publica semillas ni descargas
        leechers: 0,
        downloads: 0,
        accuracy: 'medium',
        hash,
        size: toBytes((desc.match(/Size:\s*([\d.]+\s*[KMGT]?B)/i) || [])[1] || ''),
        date
      }
    }).filter(r => r && r.title && this.categories.includes(r.category))
  }

  // Busca por cada título, comprueba anime, temporada y episodio, y ordena.
  async _find (options, mode, ep) {
    const titles = this._queryTitles(options)
    if (!titles.length) return []
    const known = buildKnown(options)
    const res = options.resolution

    const lists = await Promise.all(
      titles.map(t => this._search([t, ep].filter(Boolean).join(' ')).catch(error => {
        console.warn('[Tokyo Toshokan] Search request failed', error)
        return []
      }))
    )
    const unique = new Map()
    for (const r of lists.flat()) {
      const hash = normalizeHash(r.hash)
      if (hash && !unique.has(hash)) unique.set(hash, { ...r, hash })
    }

    return [...unique.values()]
      .filter(r => acceptRelease(parseRelease(r.title), options, mode, known, this.strictSeasons))
      .map((r, i) => ({ r, i, es: this._isLang(r.title), res: !!res && r.title.includes(res) }))
      // idioma, luego resolución pedida, luego el orden del feed (más recientes primero)
      .sort((a, b) => (b.es - a.es) || (b.res - a.res) || (a.i - b.i))
      .map(({ r, es }) => {
        const { category, ...result } = r
        return {
          ...result,
          ...languageMetadata(r.title),
          type: mode === 'batch' ? 'batch' : (es ? 'best' : 'alt')
        }
      })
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
      return (await fetchWithTimeout(`${this.url}/rss.php?terms=test`)).ok
    } catch (error) {
      console.warn('[Tokyo Toshokan] Validation request failed', error)
      return false
    }
  }
}()
