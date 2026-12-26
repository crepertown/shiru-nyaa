const RESOLUTIONS = new Set(['2160', '1080', '720', '540', '480', ''])
const ACCURACIES = new Set(['high', 'medium', 'low'])
const RESULT_TYPES = new Set(['batch', 'best', 'alt'])

const isObject = (value) => value !== null && typeof value === 'object'
const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value)
const isOptionalNumber = (query, key) => query[key] === undefined || isFiniteNumber(query[key])
const isOptionalObject = (query, key) => query[key] === undefined || isObject(query[key])

export function assertTorrentQuery (query) {
  if (!isObject(query) || Array.isArray(query)) {
    throw new TypeError('Invalid Shiru TorrentQuery: expected an object')
  }

  const valid =
    isFiniteNumber(query.anilistId) &&
    isObject(query.media) &&
    Array.isArray(query.titles) && query.titles.every(title => typeof title === 'string') &&
    RESOLUTIONS.has(query.resolution) &&
    Array.isArray(query.exclusions) && query.exclusions.every(exclusion => typeof exclusion === 'string') &&
    ['anidbAid', 'anidbEid', 'tvdbAid', 'tvdbEid', 'mvdbAid', 'episode', 'episodeCount']
      .every(key => isOptionalNumber(query, key)) &&
    isOptionalObject(query, 'mappingsA') &&
    isOptionalObject(query, 'mappingsE') &&
    (query.imdbAid === undefined || typeof query.imdbAid === 'string')

  if (!valid) throw new TypeError('Invalid Shiru TorrentQuery: fields do not match Shiru 6.10.1')
  return query
}

export function isTorrentResult (result) {
  if (!isObject(result) || Array.isArray(result)) return false

  return typeof result.title === 'string' &&
    typeof result.link === 'string' &&
    isFiniteNumber(result.seeders) &&
    isFiniteNumber(result.leechers) &&
    isFiniteNumber(result.downloads) &&
    (result.accuracy === undefined || ACCURACIES.has(result.accuracy)) &&
    typeof result.hash === 'string' &&
    isFiniteNumber(result.size) &&
    result.date instanceof Date && Number.isFinite(result.date.getTime()) &&
    (result.id === undefined || isFiniteNumber(result.id)) &&
    (result.type === undefined || RESULT_TYPES.has(result.type))
}
