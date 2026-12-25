// Verificador de resultados: decide si el título de un release corresponde
// exactamente al anime, temporada y episodio que pidió Shiru.
// Regla general: ante la duda se descarta (mejor menos resultados que mezclados).

const EXT = /\.(mkv|mp4|avi|ts|m2ts)$/i

// Minúsculas, sin acentos ni apóstrofes, solo letras y números separados por espacios.
export const norm = (s) => String(s ?? '').toLowerCase().normalize('NFKD')
  .replace(/[̀-ͯ]/g, '').replace(/['’`]/g, '')
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

const SEASON_RES = [
  /\bseason (\d{1,2})\b/,
  /\b(\d{1,2})(?:st|nd|rd|th) season\b/,
  /\bs(\d{1,2})\b/,
  /第\s*(\d{1,2})\s*期/
]

// "frieren 2nd season" -> { base: "frieren", season: 2 }
export const splitSeason = (n) => {
  for (const re of SEASON_RES) {
    const m = n.match(re)
    if (m) return { base: n.replace(re, ' ').replace(/\s+/g, ' ').trim(), season: Number(m[1]) }
  }
  return { base: n, season: undefined }
}

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

export function normalizeHash (value) {
  const hash = String(value ?? '').trim()
  if (/^[\da-f]{40}$/i.test(hash)) return hash.toLowerCase()
  if (!/^[a-z2-7]{32}$/i.test(hash)) return ''

  let bits = ''
  for (const char of hash.toUpperCase()) bits += BASE32.indexOf(char).toString(2).padStart(5, '0')
  let hex = ''
  for (let i = 0; i < 160; i += 4) hex += parseInt(bits.slice(i, i + 4), 2).toString(16)
  return hex
}

export function magnetMatchesHash (magnet, hash) {
  const normalizedHash = normalizeHash(hash)
  if (!normalizedHash || typeof magnet !== 'string' || !magnet.startsWith('magnet:?')) return false
  try {
    const params = new URL(magnet).searchParams
    return params.getAll('xt').some(value => {
      const match = value.match(/^urn:btih:(.+)$/i)
      return match && normalizeHash(match[1]) === normalizedHash
    })
  } catch {
    return false
  }
}

export function validDate (value) {
  if (value == null || value === '') return new Date(0)
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

export function nonNegativeNumber (value) {
  const number = Number(value)
  return Number.isFinite(number) && number >= 0 ? Math.floor(number) : 0
}

export function languageMetadata (title) {
  const text = String(title ?? '').normalize('NFKC').toLowerCase()
  const has = (pattern) => pattern.test(text)
  const spanish = has(/\b(?:spanish|español|espanol|latino|latam|castellano|spa|esp)\b/)
  const english = has(/\b(?:english|eng)\b/)
  const japanese = has(/\b(?:japanese|jpn|jap)\b/)
  const multi = has(/\b(?:multi|multisub|multisubs|multiple)\b/)
  const subtitleCue = has(/\b(?:sub|subs|subbed|subtitle|subtitles|softsub|softsubs)\b/)
  const audioCue = has(/\b(?:dub|dubbed|audio|dual audio)\b/)
  const sub_lang = []
  const audio_lang = []
  if (spanish && subtitleCue) sub_lang.push('es')
  if (spanish && audioCue) audio_lang.push('es')
  if (english && subtitleCue) sub_lang.push('en')
  if (english && audioCue) audio_lang.push('en')
  if (japanese && audioCue) audio_lang.push('ja')

  return {
    sub_lang,
    audio_lang,
    dual_audio: has(/\bdual[\s-]+audio\b|\bdual[\s-]+dub\b/),
    language_verified: false,
    language_source: spanish || english || japanese || multi ? 'title' : 'unknown',
    language_hints: [
      ...(spanish ? ['es'] : []),
      ...(english ? ['en'] : []),
      ...(japanese ? ['ja'] : []),
      ...(multi ? ['multi'] : [])
    ]
  }
}

export async function fetchWithTimeout (url, options = {}, timeout = 10000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeout)
  try {
    return await fetch(url, { ...options, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

export function extractRssItems (xml) {
  if (typeof xml !== 'string' || !xml.trim()) return null
  const document = xml
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, 'CDATA_TEXT')
    .replace(/<\?[\s\S]*?\?>/g, '')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
  const tokens = document.match(/<\/?[\w:.-]+(?:\s[^<>]*?)?\s*\/?>/g) || []
  if (!tokens.length) return null
  const stack = []
  for (const token of tokens) {
    const closing = /^<\//.test(token)
    const selfClosing = /\/\s*>$/.test(token)
    const name = token.match(/^<\/?([\w:.-]+)/)?.[1]
    if (!name) return null
    if (closing) {
      if (stack.pop() !== name) return null
    } else if (!selfClosing) {
      stack.push(name)
    }
  }
  if (stack.length) return null
  const root = tokens[0].match(/^<([\w:.-]+)/)?.[1]
  if (!['rss', 'rdf:RDF'].includes(root)) return null
  return xml.match(/<item\b[\s\S]*?<\/item>/gi) || []
}

// Títulos conocidos del anime (Shiru + AniList), normalizados y sin duplicados.
export function buildKnown (options = {}) {
  const t = options.media?.title || {}
  const raw = [...(options.titles || []), t.romaji, t.english, t.native, ...(options.media?.synonyms || [])]
  const seen = new Set()
  const out = []
  for (const r of raw) {
    const full = norm(r)
    if (full.length < 3 || seen.has(full)) continue
    seen.add(full)
    out.push({ full, ...splitSeason(full) })
  }
  return out
}

// Lee el título de un release: nombre, temporada, episodio o rango.
export function parseRelease (title) {
  const t = String(title ?? '').normalize('NFKC').replace(EXT, '').replace(/^\s*(\[[^\]]*\]\s*)+/, '').trim()

  // Se quitan datos técnicos (resolución, códecs, hash, año) para no confundirlos con el episodio.
  const body = t
    .replace(/[\[(](?:19|20)\d{2}[\])]/g, ' ')
    .replace(/\[[0-9a-f]{8}\]/gi, ' ')
    .replace(/\b\d{3,4}p\b/gi, ' ')
    .replace(/\b\d{3,4}x\d{3,4}\b/gi, ' ')
    .replace(/\b[xh]\.?26[45]\b/gi, ' ')
    .replace(/\b(?:aac|ddp?|eac3|ac3|flac|opus)\s?\d(?:\.\d)?\b/gi, ' ')
    .replace(/\b\d{1,2}\s?bit\b/gi, ' ')
    .replace(/\b\d\.\d\b/g, ' ')

  const patterns = [
    { type: 'range', re: /(?<![\d.])(\d{1,4})\s*(?:-|~)\s*(\d{1,4})(?![\d.])/ },
    { type: 'seasonEpisode', re: /\bS(\d{1,2})\s?E(\d{1,4})(?:v\d)?\b/i },
    { type: 'seasonEpisode', re: /\b(\d{1,2})x(\d{1,3})\b/i },
    { type: 'episode', re: /第\s*(\d{1,4})\s*(?:話|集|回)/ },
    { type: 'trailingEpisode', re: /(?:^|\s)(?:season\s+\d{1,2}|\d{1,2}(?:st|nd|rd|th)\s+season|第\s*\d{1,2}\s*期)\s+(\d{1,4})$/i },
    { type: 'episode', re: /\b(?:episode|ep)\.?\s?(\d{1,4})(?:v\d)?\b|\bE(\d{1,4})(?:v\d)?\b/i },
    { type: 'episode', re: /(?:^|\s)-\s(\d{1,4})(?:v\d)?(?=\s|$|\[|\()/ }
  ]
  const matches = patterns.flatMap(pattern => {
    const match = body.match(pattern.re)
    if (pattern.type === 'range' && match && Number(match[2]) <= Number(match[1])) return []
    return match ? [{ ...pattern, match }] : []
  }).sort((a, b) => a.match.index - b.match.index)

  let season, episode, range
  const found = matches[0]
  let cut = body.length
  if (found) {
    const { match, type } = found
    cut = type === 'trailingEpisode'
      ? match.index + match[0].lastIndexOf(match[1])
      : match.index
    if (type === 'range' && Number(match[2]) > Number(match[1])) {
      range = [Number(match[1]), Number(match[2])]
    } else if (type === 'seasonEpisode') {
      season = Number(match[1])
      episode = Number(match[2])
    } else if (type === 'trailingEpisode') {
      episode = Number(match[1])
    } else {
      episode = Number(match[1] ?? match[2])
    }
  }

  // Nombre = texto antes del episodio y antes del primer corchete o paréntesis.
  let head = body.slice(0, cut)
  head = head.split(/[\[(]/)[0]
  const names = head.split(/\s[|\/]\s/).map(norm).filter(Boolean).map(full => ({ full, ...splitSeason(full) }))

  return {
    names,
    season: season ?? names.find(n => n.season !== undefined)?.season,
    episode,
    range,
    batch: /\b(batch|complete|completa|collection)\b|全集|全\d{1,4}話/i.test(t)
  }
}

// ¿Este release es exactamente lo que se pidió?
//   mode: 'single' | 'batch' | 'movie'
//   strict: si es true, sin marcador de temporada en una secuela solo se acepta numeración absoluta.
export function acceptRelease (rel, options, mode, known = buildKnown(options), strict = true) {
  const num = (v) => Number.isFinite(v)
  const abs = options.absoluteEpisode
  const wanted = [options.episode, abs].filter(num)
  const oneShot = options.media?.episodes === 1 || options.episodeCount === 1 || options.media?.format === 'MOVIE'

  // Candidatos de lectura. Si el título no marca el episodio ("One Piece 1180"), también se
  // prueba el número final como episodio, solo si tiene 2 o más cifras (un "2" suelto
  // suele ser una secuela: "Boku no Hero Academia 2").
  const cands = []
  for (const n of rel.names) {
    cands.push({ n, episode: rel.episode })
    const tail = rel.episode == null && !rel.range && n.full.match(/^(.+?) (\d{2,4})$/)
    if (tail) cands.push({ n: { full: tail[1], ...splitSeason(tail[1]) }, episode: Number(tail[2]) })
  }

  for (const { n, episode } of cands) {
    for (const k of known) {
      const exact = n.full === k.full
      if (!exact && n.base !== k.base) continue // otro anime (p. ej. "One Piece Heroines")

      const ks = k.season ?? options.season ?? 1 // temporada que se busca
      const rs = rel.season // temporada que dice el release
      if (rs === 0 && options.season !== 0) continue // especiales
      if (rs !== undefined && rs !== ks && !(exact && rel.season === n.season)) continue // otra temporada

      // Secuela sin marcador de temporada: solo se puede verificar con numeración absoluta.
      const needsAbs = strict && !exact && rs === undefined && ks > 1

      if (mode === 'movie') {
        if (rel.range || (episode != null && !oneShot)) continue
        return true
      }

      if (mode === 'batch') {
        if (episode != null) continue
        if (rel.range) {
          const check = needsAbs ? [abs].filter(num) : wanted
          if (check.length && !check.some(w => w >= rel.range[0] && w <= rel.range[1])) continue
        } else if (needsAbs) continue
        return true
      }

      // single
      if (rel.range) continue
      if (episode == null) {
        if (!oneShot) continue
        return true
      }
      let ok
      if (needsAbs) ok = num(abs) && abs !== options.episode && episode === abs
      else if (rs !== undefined) ok = episode === options.episode || (ks === 1 && episode === abs)
      else ok = wanted.includes(episode)
      if (ok) return true
    }
  }
  return false
}
