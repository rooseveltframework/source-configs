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
    process.argv.push('--http-method', 'http')

    assert.deepStrictEqual(sourceConfig(schema).httpMethod, 'http')

    process.argv = processArgv.slice()
  })

  it('should use fallback with invalid enum', () => {
    process.argv.push('--http-method', 'httpz')

    assert.deepStrictEqual(sourceConfig(schema).httpMethod, 'http')

    process.argv = processArgv.slice()
  })

  it('should set an invalid enum with no default to null', () => {
    process.argv.push('--no-default', 'sometimes')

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

  it('should accept enum values that are strings which look like numbers or booleans', () => {
    process.env.ENUM_VERSION_TEST = '1.10'
    process.env.ENUM_CACHE_TEST = 'true'
    const argv = process.argv
    process.argv = [...argv, '--enum-node-test', '22']
    const config = require('../source-configs')({
      version: { envVar: 'ENUM_VERSION_TEST', values: ['1.9', '1.10'] },
      cache: { envVar: 'ENUM_CACHE_TEST', values: ['true', 'false', 'auto'] },
      node: { commandLineArg: '--enum-node-test', values: ['20', '22'], default: '20' }
    })
    process.argv = argv
    delete process.env.ENUM_VERSION_TEST
    delete process.env.ENUM_CACHE_TEST
    assert.deepStrictEqual(config, { version: '1.10', cache: 'true', node: '22' })
  })

  it('should accept enum values of different types when the default is a string', () => {
    process.env.ENUM_MIXED_TEST = 'true'
    const argv = process.argv
    process.argv = [...argv, '--enum-scale-test', '.5']
    const config = require('../source-configs')({
      cache: { envVar: 'ENUM_MIXED_TEST', values: [true, false, 'auto'], default: 'auto' },
      scale: { commandLineArg: '--enum-scale-test', values: [0.5, 1, 'fit'], default: 'fit' }
    })
    process.argv = argv
    delete process.env.ENUM_MIXED_TEST
    assert.deepStrictEqual(config, { cache: true, scale: 0.5 })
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
