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

  it('should not mask a config added by a transform function for having the same name as a secret', () => {
    const config = require('../source-configs')({ pass: { default: 'hunter2', secret: true } }, {
      transform: config => { config.added = { pass: 1 } }
    })

    assert.deepStrictEqual(config.safelyPrintSchema(), { pass: '********', added: { pass: 1 } })
  })
})

describe('print config schema with secrets in other values', () => {
  const sourceConfig = require('../source-configs')
  const pass = { default: 'p@ss$word', secret: true }

  it('should mask secrets in what user-defined functions return', () => {
    const config = sourceConfig({
      db: { pass, pin: { default: 123456, secret: true } },
      text: config => `db://${config.db.pass}:${config.db.pass}@localhost?pin=${config.db.pin}`,
      encoded: config => `db://app:${encodeURIComponent(config.db.pass)}@localhost`,
      url: config => new URL(`http://app:${config.db.pin}@localhost`),
      number: config => config.db.pin,
      nested: config => ({ client: 'db', connection: { __proto__: null, user: 'app', args: ['--pass', config.db.pass] } })
    })

    assert.deepStrictEqual(config.safelyPrintSchema(), {
      db: { pass: '********', pin: '********' },
      text: 'db://********:********@localhost?pin=********',
      encoded: 'db://app:********@localhost',
      url: 'http://app:********@localhost/',
      number: '********',
      nested: { client: 'db', connection: { user: 'app', args: ['--pass', '********'] } }
    })
    assert.strictEqual(config.nested.connection.args[1], 'p@ss$word')
  })

  it('should mask every part of a secret that is an array or object, and all of a secret that contains another', () => {
    const config = sourceConfig({
      keys: { default: ['key', 'key-2'], secret: true },
      login: { default: { token: 'abc\ud800' }, secret: true },
      headers: config => [...config.keys, config.login.token].map(key => `Bearer ${key}`)
    })

    assert.deepStrictEqual(config.safelyPrintSchema().headers, ['Bearer ********', 'Bearer ********', 'Bearer ********'])
  })

  it('should mask secrets in values a transform function adds, including secrets it changes or removes', () => {
    const added = sourceConfig({ pass }, {
      transform: config => {
        config.before = `db://${config.pass}`
        config.pass = 'changed'
        config.after = `db://${config.pass}`
      }
    })
    const removed = sourceConfig({ db: { pass } }, { transform: config => ({ db: `db://${config.db.pass}` }) })

    assert.deepStrictEqual(added.safelyPrintSchema(), { pass: '********', before: 'db://********', after: 'db://********' })
    assert.deepStrictEqual(removed.safelyPrintSchema(), { db: 'db://********' })
  })

  it('should not mask anything else', () => {
    const date = new Date()
    const config = sourceConfig({
      user: { default: 'postgres' },
      pass: { default: 'postgres', secret: true },
      token: { secret: true },
      empty: { default: '', secret: true },
      off: { default: false, secret: true },
      hasPass: config => Boolean(config.pass),
      tokenUrl: () => 'https://example.com/token?debug=false',
      list: () => [date, null, 0, false]
    })

    const { user, hasPass, tokenUrl, list } = config.safelyPrintSchema()
    assert.deepStrictEqual({ user, hasPass, tokenUrl, list }, { user: 'postgres', hasPass: true, tokenUrl: 'https://example.com/token?debug=false', list: [date, null, 0, false] })
  })

  it('should handle a user-defined function that returns its own config', () => {
    const safeSchema = sourceConfig({ pass, self: config => config }).safelyPrintSchema()

    assert.strictEqual(safeSchema.self, safeSchema)
    assert.strictEqual(safeSchema.pass, '********')
  })
})
