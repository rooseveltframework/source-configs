const { describe, it, before, after } = require('node:test')
const assert = require('node:assert')
const processArgv = process.argv.slice()
let sourceConfig
let schema

describe('custom configuration', function () {
  before(() => {
    // add some cli arguments
    process.argv.push('--api-route')
    process.argv.push('/api/b')

    schema = require('./schema.json')
    sourceConfig = require('../source-configs')
  })

  after(() => {
    // reset cli argument set
    process.argv = processArgv
  })

  it('should prioritize custom source object', () => {
    const config = sourceConfig(schema, {
      logging: false,
      sources: [
        { apiRoute: '/api/c' },
        'command line'
      ]
    })
    assert.strictEqual(config.apiRoute, '/api/c')
  })

  it('should keep the config a transform function mutated when it returns nothing', () => {
    const config = sourceConfig(schema, {
      logging: false,
      transform: params => {
        params.apiRoute = '/api/mutated'
        // returns nothing and mutates the config in place
      }
    })
    assert.strictEqual(config.apiRoute, '/api/mutated')
  })

  it('should use the config a transform function returns, even when it is a new object', () => {
    const config = sourceConfig(schema, {
      logging: false,
      transform: () => {
        return { replaced: true }
      }
    })
    assert.deepStrictEqual(config, { replaced: true })
  })

  it('should not throw when a custom source sets a config along the path to a deeper one to null', () => {
    // a null along the path to webUrlObj.host stops the lookup
    const config = sourceConfig({ webUrlObj: { host: { default: 'localhost' } } }, {
      logging: false,
      sources: [{ webUrlObj: null }]
    })
    assert.strictEqual(config.webUrlObj.host, 'localhost')
  })

  it('should post-process config with transform function', () => {
    const config = sourceConfig(schema, {
      logging: false,
      transform: (params, flags) => {
        if (flags['api-route'] === '/api/b') {
          params.apiRoute = '/api/d'
        }

        return params
      }
    })
    assert.strictEqual(config.apiRoute, '/api/d')
  })
})

describe('Source handling', () => {
  const sourceConfig = require('../source-configs')

  it('should accept envVar and commandLineArg as strings naming the built-in sources', () => {
    process.env.ALIAS_ENV_TEST = 'fromenv'
    const envConfig = sourceConfig({ a: { envVar: 'ALIAS_ENV_TEST', default: 'def' } }, { sources: ['envVar'] })
    delete process.env.ALIAS_ENV_TEST
    assert.strictEqual(envConfig.a, 'fromenv')

    const argv = process.argv
    process.argv = [...argv, '--alias-cli-test', 'fromcli']
    const cliConfig = sourceConfig({ a: { commandLineArg: '--alias-cli-test', default: 'def' } }, { sources: ['commandLineArg'] })
    process.argv = argv
    assert.strictEqual(cliConfig.a, 'fromcli')
  })

  it('should read a single short flag given as a string', () => {
    const argv = process.argv
    process.argv = [...argv, '-q', '5']
    const config = sourceConfig({ q: { commandLineArg: '-q', default: 1 } })
    process.argv = argv
    assert.strictEqual(config.q, 5)
  })

  it('should skip a null source rather than crash', () => {
    assert.strictEqual(sourceConfig({ a: { default: 1 } }, { sources: [null, { a: 2 }] }).a, 2)
  })

  it('should not modify the options object passed in', () => {
    const options = { logging: false }
    sourceConfig({ a: { default: 1 } }, options)
    assert.deepStrictEqual(options, { logging: false })
  })

  it('should set invalid schema entries to null rather than crash', () => {
    assert.deepStrictEqual(sourceConfig({ a: null, b: 'hello', c: 5, d: [] }), { a: null, b: null, c: null, d: null })
  })
})
