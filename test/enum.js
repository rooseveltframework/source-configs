const { describe, it, before, after } = require('node:test')
const assert = require('node:assert')
const processArgv = process.argv.slice()

let sourceConfig
let schema

describe('Enums', () => {
  before(() => {
    sourceConfig = require('../source-configs')
    schema = require('./schema.json')
  })

  after(() => {
    process.argv = processArgv
  })

  it('should pass with a valid enum', () => {
    process.argv.push('--http-method')
    process.argv.push('http')

    assert.deepStrictEqual(sourceConfig(schema).httpMethod, 'http')

    process.argv = processArgv.slice()
  })

  it('should use fallback with invalid enum', () => {
    process.argv.push('--http-method')
    process.argv.push('httpz')

    assert.deepStrictEqual(sourceConfig(schema).httpMethod, 'http')

    process.argv = processArgv.slice()
  })

  it('should use passed arg with invalid enum and no default', () => {
    process.argv.push('--no-default')
    process.argv.push('sometimes')

    assert.deepStrictEqual(sourceConfig(schema).enumWithoutDefault, null)

    process.argv = processArgv.slice()
  })
})

describe('Enums with typecast values', () => {
  it('should accept a numeric enum value supplied as an environment variable string', () => {
    process.env.ENUM_PORT_TEST = '8081'
    const config = require('../source-configs')({ port: { envVar: 'ENUM_PORT_TEST', values: [8080, 8081], default: 8080 } })
    delete process.env.ENUM_PORT_TEST
    assert.strictEqual(config.port, 8081)
  })

  it('should accept an array whose entries are all valid values', () => {
    const config = require('../source-configs')({ methods: { values: ['get', 'post', 'put'], default: ['get'] } }, {
      sources: [{ methods: ['get', 'post'] }]
    })
    assert.deepStrictEqual(config.methods, ['get', 'post'])
  })

  it('should reject an array with an entry that is not a valid value', () => {
    const config = require('../source-configs')({ methods: { values: ['get', 'post'], default: ['get'] } }, {
      sources: [{ methods: ['get', 'nope'] }]
    })
    assert.deepStrictEqual(config.methods, ['get'])
  })
})
