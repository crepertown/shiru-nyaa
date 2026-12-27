import AbstractSource from './abstract.js'
import { isTorrentResult } from './contract.js'
import { acceptRelease, buildKnown, parseRelease } from './match.js'
import { parseNyaaRss } from './nyaa-rss.js'
const LANGUAGES = ['spanish', 'spa', 'esp', 'latino', 'castellano', 'multi', 'multisub', 'multisubs', 'multiple']

export default new class NyaaLatest extends AbstractSource {
    url = 'https://nyaa.si'
  strictSeasons = true

  _isLang (title) {
    return new RegExp(`\\b(${LANGUAGES.join('|')})\\b`, 'i').test(title)
  }

  async _search () {
    const res = await fetch(this.url)
    if (!res?.ok) return []

    return parseNyaaRss(await res.text()).filter(result => result.anime)
  }

  async _find (options, mode) {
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
