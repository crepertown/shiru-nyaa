const ACCURACIES = new Set(['high', 'medium', 'low'])
const RESULT_TYPES = new Set(['batch', 'best', 'alt'])
const BTIH = /^(?:[a-f\d]{40}|[a-z2-7]{32})$/i

const isObject = (value) => value !== null && typeof value === 'object'

const isValidMagnet = (link, hash) => {
  if (typeof link !== 'string' || typeof hash !== 'string' || !BTIH.test(hash)) return false

  let url
  try {
    url = new URL(link)
  } catch {
    return false
  }

  const xt = url.searchParams.get('xt') || ''
  return url.protocol === 'magnet:' &&
    xt.toLowerCase() === `urn:btih:${hash.toLowerCase()}`
}

export function isTorrentResult (result) {
  if (!isObject(result) || Array.isArray(result)) return false

  return typeof result.title === 'string' &&
    isValidMagnet(result.link, result.hash) &&
    Number.isFinite(result.seeders) &&
    Number.isFinite(result.leechers) &&
    Number.isFinite(result.downloads) &&
    (result.accuracy === undefined || ACCURACIES.has(result.accuracy)) &&
    Number.isFinite(result.size) &&
    result.date instanceof Date && Number.isFinite(result.date.getTime()) &&
    (result.id === undefined || Number.isFinite(result.id)) &&
    (result.type === undefined || RESULT_TYPES.has(result.type))
}
