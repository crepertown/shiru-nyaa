export default class AbstractSource {
  url = ''

  async single () { throw new Error('Source does not implement method #single()') }
  async batch () { throw new Error('Source does not implement method #batch()') }
  async movie () { throw new Error('Source does not implement method #movie()') }
  async validate () { throw new Error('Source does not implement method #validate()') }
}
