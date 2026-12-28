const { describe, it } = require('node:test')
const assert = require('node:assert')

describe('string with no default value', () => {
  it('should correctly populate string with no default value', function () {
    const config = require('../source-configs')(require('./schema.json'))

    assert.deepStrictEqual(config.stringWithoutDefault, 'stringWithoutDefault')
  })

  it('should include the names of the groups a config is in', () => {
    assert.deepStrictEqual(require('../source-configs')({ websocket: { port: {} } }), { websocket: { port: 'websocket.port' } })
  })

  it('should keep a default of null', () => {
    assert.deepStrictEqual(require('../source-configs')({ port: { default: null } }), { port: null })
  })
})
