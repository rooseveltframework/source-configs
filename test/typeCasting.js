const { describe, it, beforeEach } = require('node:test')
const assert = require('node:assert')

let schema
let sourceConfig

describe('Type casting', function () {
  beforeEach(function () {
    sourceConfig = require('../source-configs')
    schema = {
      allStrings: {
        default: ['var1', 'var2', 'var3']
      },
      shouldTypecast: {
        default: ['1', 'true', 'var3']
      }
    }
  })

  it('should not typecast entry from all strings', function () {
    assert.deepStrictEqual(sourceConfig(schema).allStrings, ['var1', 'var2', 'var3'])
  })

  it('should typecast entry to corresponding types', function () {
    assert.deepStrictEqual(sourceConfig(schema).shouldTypecast, [1, true, 'var3'])
  })

  it('should typecast the strings in an array that also holds other types', function () {
    const config = sourceConfig({ mixed: { default: [] } }, {
      sources: [{ mixed: [1, '2', 'true', 'three', null] }]
    })

    assert.deepStrictEqual(config.mixed, [1, 2, true, 'three', null])
  })

  it('should typecast negative numbers and decimals', function () {
    const config = sourceConfig({
      negative: { default: 0 },
      decimal: { default: 0 },
      negativeDecimal: { default: 0 }
    }, {
      sources: [{ negative: '-3', decimal: '1.5', negativeDecimal: '-1.5' }]
    })

    assert.deepStrictEqual(config, { negative: -3, decimal: 1.5, negativeDecimal: -1.5 })
  })

  it('should leave a string that merely contains a number alone', function () {
    const config = sourceConfig({
      version: { default: '' },
      signed: { default: '' },
      spaced: { default: '' }
    }, {
      sources: [{ version: '1.2.3', signed: '+5', spaced: '5 ' }]
    })

    assert.deepStrictEqual(config, { version: '1.2.3', signed: '+5', spaced: '5 ' })
  })

  it('should leave an integer too large for a number to hold exactly as a string', function () {
    const config = sourceConfig({ id: { default: 0 }, max: { default: 0 } }, {
      sources: [{ id: '123456789012345678', max: '9007199254740991' }]
    })

    assert.deepStrictEqual(config, { id: '123456789012345678', max: 9007199254740991 })
  })

  it('should keep the numbers yargs-parser recognizes on the command line', function () {
    const argv = process.argv
    process.argv = [...argv, '--typecast-ratio', '.5', '--typecast-timeout', '1e3']
    const config = sourceConfig({
      ratio: { commandLineArg: '--typecast-ratio', default: 1 },
      timeout: { commandLineArg: '--typecast-timeout' }
    })
    process.argv = argv

    assert.deepStrictEqual(config, { ratio: 0.5, timeout: 1000 })
  })

  it('should leave an empty string as an empty string rather than casting it to a number', function () {
    const config = sourceConfig({ blank: { default: 'unset' } }, {
      sources: [{ blank: '' }]
    })

    assert.strictEqual(config.blank, '')
  })
})

describe('Type casting configs declared as strings', () => {
  it('should leave a numeric-looking value alone when the default is a non-empty string', () => {
    process.env.ZIP_TEST = '01234'
    const config = require('../source-configs')({ zip: { envVar: 'ZIP_TEST', default: '00000' }, flag: { default: 'true' } })
    delete process.env.ZIP_TEST
    assert.deepStrictEqual(config, { zip: '01234', flag: 'true' })
  })

  it('should leave numeric-looking command line arguments alone when the default is a non-empty string', () => {
    const argv = process.argv
    process.argv = [...argv, '--typecast-version', '1.10', '--typecast-zip', '01234', '--typecast-zip', '12345']
    const config = require('../source-configs')({
      version: { commandLineArg: '--typecast-version', default: '1.0' },
      zip: { commandLineArg: '--typecast-zip', default: '00000' }
    })
    process.argv = argv
    assert.deepStrictEqual(config, { version: '1.10', zip: ['01234', '12345'] })
  })
})
