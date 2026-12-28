const { describe, it, before } = require('node:test')
const assert = require('node:assert')

let sourceConfig
let config

describe('Help menu', () => {
  before(function () {
    sourceConfig = require('../source-configs')
    config = sourceConfig(require('./schema.json'))
  })

  it('should create menu based on provided schema', function () {
    const resultingMenu =
`Options:
  --timeout                   timeout in ms (default: 5000)
  --api-route                 base route for API (default: /api/)
  --ex-bool                   example boolean (default: false)
  --ex-string                 example string (default: String)
  -a, --arg-array             Example array of command line args (default: )
  --http-method               example enum (default: http)
  --no-default                enum with no default
  --swd, --string-no-default  string with no default
  --web-http-method           http method (default: http)
  --web-host                  web host url (default: localhost)
  --web-port                  web port (default: 8081)
`
    assert.deepStrictEqual(config.printHelp(), resultingMenu)
  })

  it('should describe a config that uses description rather than its desc alias', () => {
    const documentedConfig = sourceConfig({
      documented: {
        commandLineArg: '--documented',
        description: 'written the way the docs describe',
        default: 1
      }
    })

    assert.deepStrictEqual(documentedConfig.printHelp(), 'Options:\n  --documented                written the way the docs describe (default: 1)\n')
  })

  it('should treat a config carrying nothing but a description as a config rather than a group of them', () => {
    const config = sourceConfig({
      describedOnly: { description: 'has no other metadata' },
      descOnly: { desc: 'has no other metadata' }
    })

    // a config with no default takes its own name as its value
    assert.deepStrictEqual(config, { describedOnly: 'describedOnly', descOnly: 'descOnly' })
  })
})

describe('Help menu edge cases', () => {
  const sourceConfig = require('../source-configs')

  it('should include configs nested in groups', () => {
    const config = sourceConfig({ ws: { port: { commandLineArg: '--ws-port', description: 'port', default: 1 } } })
    assert.strictEqual(config.printHelp(), 'Options:\n  --ws-port                   port (default: 1)\n')
  })

  it('should mask the default of a secret config', () => {
    const config = sourceConfig({ pass: { commandLineArg: '--pass', default: 'hunter2', secret: true } })
    assert.strictEqual(config.printHelp().includes('hunter2'), false)
    assert.strictEqual(config.printHelp().includes('(default: ********)'), true)
  })

  it('should separate command line arguments that fill the column from the description', () => {
    const config = sourceConfig({ host: { commandLineArg: ['--websocket-host-url', '--ws-host', '-h'], description: 'host' } })
    assert.strictEqual(config.printHelp(), 'Options:\n  -h, --ws-host, --websocket-host-url host\n')
  })

  it('should print an object default as JSON', () => {
    const config = sourceConfig({ opts: { commandLineArg: '--opts', default: { a: 1 } } })
    assert.strictEqual(config.printHelp().includes('(default: {"a":1})'), true)
  })
})
