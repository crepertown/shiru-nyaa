const TRACKERS = [
  'http://nyaa.tracker.wf:7777/announce',
  'udp://open.stat.eu:1337/announce',
  'udp://tracker.opentrackr.org:1337/announce',
  'udp://exodus.desync.com:6969/announce'
]

const UNITS = { b: 1, kib: 1024, mib: 1024 ** 2, gib: 1024 ** 3, tib: 1024 ** 4 }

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

export function parseNyaaRss (xml) {
  const items = xml.match(/<item>[\s\S]*?<\/item>/g) || []
  const trackers = TRACKERS.map(t => `&tr=${encodeURIComponent(t)}`).join('')

  return items.map(item => {
    const title = tag(item, 'title')
    const hash = tag(item, 'nyaa:infoHash').toLowerCase()
    const category = tag(item, 'nyaa:categoryId')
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
      raw: category === '1_4',
      anime: category.startsWith('1_')
    }
  }).filter(result => result.hash)
}
