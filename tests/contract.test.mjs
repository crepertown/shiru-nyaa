import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import nyaaLatest from '../sources/nyaa-latest.js'
import tokyotosho from '../sources/tokyotosho.js'
import { assertTorrentQuery, isTorrentResult } from '../sources/contract.js'
import { acceptRelease, buildKnown, parseRelease } from '../sources/match.js'

const query = {
  anilistId: 123,
  media: {},
  titles: ['Series Season 2'],
  episode: 1,
  episodeCount: 12,
  resolution: '1080',
  exclusions: []
}

const hash = 'a'.repeat(40)
const nyaaFeed = `<rss><channel><item>
  <title>[Group] Series Season 2 - 01 [1080p].mkv</title>
  <guid>https://nyaa.si/view/123</guid>
  <nyaa:infoHash>${hash}</nyaa:infoHash>
  <nyaa:seeders>4</nyaa:seeders><nyaa:leechers>2</nyaa:leechers>
  <nyaa:downloads>20</nyaa:downloads><nyaa:size>10 MiB</nyaa:size>
  <pubDate>Fri, 26 Dec 2025 12:00:00 +0000</pubDate>
  <nyaa:categoryId>1_0</nyaa:categoryId>
</item><item>
  <title>[Group] Series Season 2 - 01 [1080p].mkv</title>
  <nyaa:infoHash>${'b'.repeat(40)}</nyaa:infoHash>
  <nyaa:seeders>4</nyaa:seeders><nyaa:leechers>2</nyaa:leechers>
  <nyaa:downloads>20</nyaa:downloads><nyaa:size>10 MiB</nyaa:size>
  <pubDate>invalid-date</pubDate><nyaa:categoryId>1_0</nyaa:categoryId>
</item></channel></rss>`
const tokyoFeed = `<rss><channel><item>
  <title>[Group] Series Season 2 - 01 [1080p].mkv</title>
  <guid>https://www.tokyotosho.info/?id=123</guid>
  <category>anime</category>
  <description><![CDATA[Size: 10 MB magnet:?xt=urn:btih:${hash}&dn=Series]]></description>
  <pubDate>Fri, 26 Dec 2025 12:00:00 +0000</pubDate>
</item><item>
  <title>[Group] Series Season 2 - 01 [1080p].mkv</title>
  <category>anime</category>
  <description><![CDATA[Size: 10 MB magnet:?xt=urn:btih:${'b'.repeat(40)}&dn=Series]]></description>
  <pubDate>invalid-date</pubDate>
</item></channel></rss>`

test('accepts TorrentQuery fields declared by Shiru 6.10.1', () => {
  assert.equal(assertTorrentQuery(query), query)
  assert.throws(() => assertTorrentQuery({ ...query, resolution: '1440' }), /TorrentQuery/)
  assert.throws(() => assertTorrentQuery({ ...query, titles: ['Series', 2] }), /TorrentQuery/)
})

test('accepts and rejects TorrentResult shapes against the official contract', () => {
  const result = {
    title: 'Series',
    link: `magnet:?xt=urn:btih:${hash}`,
    seeders: 1,
    leechers: 0,
    downloads: 2,
    accuracy: 'medium',
    hash,
    size: 1024,
    date: new Date('2025-12-26T12:00:00Z'),
    type: 'alt'
  }

  assert.equal(isTorrentResult(result), true)
  assert.equal(isTorrentResult({ ...result, date: new Date('invalid') }), false)
  assert.equal(isTorrentResult({ ...result, type: 'unknown' }), false)
  assert.equal(isTorrentResult({ ...result, size: '1024' }), false)
})

test('matches a season encoded in titles without undeclared season fields', () => {
  const known = buildKnown(query)
  const release = parseRelease('[Group] Series Season 2 - 01 [1080p].mkv')
  const missingEpisode = parseRelease('[Group] Series Season 2 [1080p].mkv')

  assert.equal(acceptRelease(release, query, 'single', known), true)
  assert.equal(acceptRelease(missingEpisode, query, 'single', known), false)
})

test('both providers return only Shiru TorrentResult objects for a contract query', async (t) => {
  const originalFetch = globalThis.fetch
  t.after(() => { globalThis.fetch = originalFetch })
  globalThis.fetch = async (url) => ({
    ok: true,
    text: async () => String(url).includes('nyaa.si') ? nyaaFeed : tokyoFeed
  })

  for (const source of [nyaaLatest, tokyotosho]) {
    const results = await source.single(query)
    assert.equal(results.length, 1)
    assert.equal(results.every(isTorrentResult), true)
  }
})

test('manifest names fit Shiru limits without changing extension identifiers', async () => {
  const manifest = JSON.parse(await readFile(new URL('../index.json', import.meta.url), 'utf8'))

  assert.deepEqual(manifest.map(source => source.id), ['nyaa-latest-rss-personal', 'tokyotosho-rss-personal'])
  assert.ok(manifest.every(source => source.name.length <= 16))
})
