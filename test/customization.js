const { describe, it, before, after } = require('node:test')
const assert = require('node:assert')
const Logger = require('roosevelt-logger')
const processArgv = process.argv.slice()
let sourceConfig
let schema

describe('custom configuration', function () {
  before(() => {
    // add some cli arguments
    process.argv.push('--api-route', '/api/b')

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

  it('should use the first source, and the first environment variable, that sets a config', () => {
    process.env.PRIORITY_TEST_1 = 'first'
    process.env.PRIORITY_TEST_2 = 'second'
    const schema = { a: { envVar: ['PRIORITY_TEST_1', 'PRIORITY_TEST_2'] }, b: { default: 'default' } }
    const envFirst = sourceConfig(schema, { sources: ['environment variable', { a: 'custom', b: 'custom' }] })
    const customFirst = sourceConfig(schema, { sources: [{ a: 'custom' }, { a: 'later', b: 'later' }, 'environment variable'] })
    delete process.env.PRIORITY_TEST_1
    delete process.env.PRIORITY_TEST_2
    assert.deepStrictEqual(envFirst, { a: 'first', b: 'custom' })
    assert.deepStrictEqual(customFirst, { a: 'custom', b: 'later' })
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

  it('should warn about names that are not a built-in source', t => {
    const logs = []
    t.mock.method(Logger.prototype, '_createLog', (name, args) => logs.push(args.join(' ')))
    const config = sourceConfig({ a: { default: 1 } }, { sources: ['command line', 'enviroment variable', 'cli', '', null, { a: 2 }] })
    assert.strictEqual(config.a, 2)
    assert.deepStrictEqual(logs, [
      'Warning: Trying to use the source "enviroment variable", but there is no built-in source by that name. Did you mean: environment variable?',
      'Warning: Trying to use the source "cli", but there is no built-in source by that name. Did you mean: command line, commandLineArg, environment variable, envVar?'
    ])
  })

  it('should source a config with a period in its name from a custom source', () => {
    const config = sourceConfig({ 'example.com': { port: { default: 80 } } }, { sources: [{ 'example.com': { port: 8080 } }] })
    assert.deepStrictEqual(config, { 'example.com': { port: 8080 } })
  })

  it('should copy arrays so that changing the config does not change a custom source', () => {
    const list = ['1', 'b']
    const config = sourceConfig({ typecast: { default: [] }, string: { default: 'a' }, enum: { values: ['1', 'b'] } }, {
      sources: [{ typecast: list, string: list, enum: list }]
    })
    assert.deepStrictEqual(config, { typecast: [1, 'b'], string: ['1', 'b'], enum: ['1', 'b'] })
    for (const name in config) assert.notStrictEqual(config[name], list)
  })

  it('should disable logging only when the logging option is false', t => {
    const { mock } = t.mock.method(Logger.prototype, 'disableLogging')
    sourceConfig({ a: { default: 1 } }, { logging: true })
    assert.strictEqual(mock.callCount(), 0)
    sourceConfig({ a: { default: 1 } }, { logging: false })
    assert.strictEqual(mock.callCount(), 1)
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
