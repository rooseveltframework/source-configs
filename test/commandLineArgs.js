const { describe, it, before, after } = require('node:test')
const assert = require('node:assert')
const processArgv = process.argv.slice()

let config

describe('Command Line Arguments', () => {
  before(() => {
    // setup some cli flags
    process.argv = ['node', 'app.js', '--api-route', '/api/b', '--timeout', '4000', '--ex-bool', '-a', 'foobar', '--server.port', '8080']

    config = require('../source-configs')(require('./schema.json'))
  })

  after(() => {
    process.argv = processArgv
  })

  it('will take a string from a command line argument', () => {
    assert.deepStrictEqual(config.apiRoute, '/api/b')
  })

  it('will parse strings to ints', () => {
    assert.deepStrictEqual(config.timeout, 4000)
  })

  it('will parse strings to bools', () => {
    assert.deepStrictEqual(config.exBool, true)
  })

  it('will work with an array of command line args', () => {
    assert.deepStrictEqual(config.commandLineArgArray, 'foobar')
  })

  it('will return the default if a field is not in a command line argument', () => {
    assert.deepStrictEqual(config.exString, 'String')
  })

  it('will work with command line args that have a period in their name', () => {
    const config = require('../source-configs')({
      port: { commandLineArg: '--server.port', default: 80 },
      host: { commandLineArg: '--server.host', default: 'localhost' },
      server: { commandLineArg: '--server', default: {} }
    })

    assert.deepStrictEqual(config, { port: 8080, host: 'localhost', server: { port: 8080 } })
  })
})
