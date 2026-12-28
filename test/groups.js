const { describe, it } = require('node:test')
const assert = require('node:assert')
const sourceConfig = require('../source-configs')

describe('Telling configs apart from groups of configs', () => {
  it('should source the configs in a group that are named after metadata', () => {
    const config = sourceConfig({
      page: { title: { default: 'Home' }, description: { default: 'About' }, desc: { default: 'a' } },
      session: { secret: { default: 'hunter2' } },
      stats: { values: { default: 1 }, total: { default: 2 } }
    })
    assert.deepStrictEqual(config, {
      page: { title: 'Home', description: 'About', desc: 'a' },
      session: { secret: 'hunter2' },
      stats: { values: 1, total: 2 }
    })
  })

  it('should run the user-defined functions in a group that are named after metadata', () => {
    const config = sourceConfig({
      page: { title: { default: 'Home' }, description: page => page.title + ' page' },
      stats: { total: { default: 2 }, values: stats => stats.total * 2 }
    })
    assert.deepStrictEqual(config, { page: { title: 'Home', description: 'Home page' }, stats: { total: 2, values: 4 } })
  })

  it('should treat an entry that only has a secret flag as a config', () => {
    const config = sourceConfig({ pass: { secret: true }, unset: { secret: true } }, { sources: [{ pass: 'hunter2' }] })
    assert.deepStrictEqual(config, { pass: 'hunter2', unset: 'unset' })
    assert.deepStrictEqual(config.safelyPrintSchema(), { pass: '********', unset: '********' })
  })

  it('should treat an entry with a null description as a config', () => {
    assert.deepStrictEqual(sourceConfig({ port: { description: null, default: 80 } }), { port: 80 })
  })
})
