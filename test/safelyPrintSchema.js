const { describe, it } = require('node:test')
const assert = require('node:assert')

describe('print config schema', () => {
  it('should safely print config schema', function () {
    const config = require('../source-configs')(require('./schema.json'))

    const safeSchema = JSON.stringify(config.safelyPrintSchema())
    assert.deepStrictEqual(safeSchema.includes('"sensitiveInfo":"********"'), true)
  })
})

describe('print config schema with nested secrets', () => {
  it('should mask secrets nested in groups without altering the config', () => {
    const config = require('../source-configs')({
      db: { user: { default: 'admin' }, pass: { default: 'hunter2', secret: true } }
    })

    assert.deepStrictEqual(config.safelyPrintSchema(), { db: { user: 'admin', pass: '********' } })
    assert.strictEqual(config.db.pass, 'hunter2')
  })
})
