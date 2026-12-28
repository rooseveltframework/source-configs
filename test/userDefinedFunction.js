const { describe, it, beforeEach } = require('node:test')
const assert = require('node:assert')

let schema
let sourceConfig

describe('User-defined functions', function () {
  beforeEach(function () {
    sourceConfig = require('../source-configs')
    schema = {
      userFunction: 'user-defined function'
    }
  })

  it('should expect user-defined function is true', function () {
    schema.userFunction = function () {
      return true
    }

    assert.deepStrictEqual(sourceConfig(schema).userFunction, true)
  })

  it('should set a user-defined function that was never implemented to null', function () {
    assert.deepStrictEqual(sourceConfig(schema).userFunction, null)
  })
})

describe('User-defined function ordering', () => {
  it('should see sibling configs declared after it while keeping the schema key order', () => {
    const config = require('../source-configs')({
      url: c => c.host + ':' + c.port,
      host: { default: 'localhost' },
      port: { default: 80 }
    })

    assert.strictEqual(config.url, 'localhost:80')
    assert.deepStrictEqual(Object.keys(config), ['url', 'host', 'port'])
  })

  it('should let a later user-defined function see the result of an earlier one', () => {
    const config = require('../source-configs')({ a: () => 1, b: c => c.a + 1 })
    assert.deepStrictEqual(config, { a: 1, b: 2 })
  })
})
