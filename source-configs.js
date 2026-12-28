const Logger = require('roosevelt-logger')
const yargsParser = require('yargs-parser')

// what printHelp and safelyPrintSchema show in place of a secret
const SECRET_MASK = '********'

// yargs-parser options that keep the periods in flag names and leave numbers as strings
const RAW = { configuration: { 'dot-notation': false, 'parse-numbers': false } }

function sourceConfigs (schema, config) {
  // ensure config is an object
  config = config || {}

  // setup the logger
  const logger = new Logger({
    params: {
      disable: ['SILENT_MODE'] // disable logging during tests
    }
  })

  // disable logging if config turns it off
  if (config.logging === false) logger.disableLogging()

  // set default source priority when unset and use one name for each built-in source
  const sources = (config.sources || ['command line', 'environment variable']).map(source => {
    const name = typeof source === 'string' ? source : source?.name
    if (name === 'command line' || name === 'commandLineArg') return 'command line'
    if (name === 'environment variable' || name === 'envVar') return 'environment variable'

    // warn about a name that no built-in source has, e.g. a misspelling, and suggest every name if none are similar
    if (source && typeof source === 'string') {
      const names = ['command line', 'commandLineArg', 'environment variable', 'envVar']
      const similar = similarNames(source, names)
      logger.warn(`Warning: Trying to use the source "${source}", but there is no built-in source by that name. Did you mean: ${(similar.length ? similar : names).join(', ')}?`)
    }
    return source
  })

  // parse cli args
  const commandLineArgs = yargsParser(process.argv.slice(2))
  const rawArgs = yargsParser(process.argv.slice(2), RAW)

  // build the configuration
  let configs = parseObject([], schema, { commandLineArgs, rawArgs, sources, logger })

  // remember the secrets before a transform function can change or remove them
  const secrets = new Set()
  findSecrets('', schema, configs, secrets)

  // warn about configs supplied by a custom source that the schema doesn't define, e.g. misspellings
  const unknownConfigs = []
  if (config.suggestions !== false) {
    for (const source of sources) {
      if (isPlainObject(source)) findUnknownConfigs('', schema, source, unknownConfigs)
    }
  }
  for (const { path, suggestions } of unknownConfigs) {
    const suggestion = suggestions.length ? ` Did you mean: ${suggestions.join(', ')}?` : ''
    logger.warn(`Warning: Trying to set config.${path}, but the schema does not define that config.${suggestion}`)
  }

  // run transformation on config if function is in use
  if (typeof config.transform === 'function') {
    const transformed = config.transform(configs, commandLineArgs)
    if (transformed !== undefined) configs = transformed
  }

  // expose the features as non-enumerable properties of the config, unless it can't be extended, e.g. it is null or frozen
  const features = {
    commandLineArgs,
    yargsParser,
    printHelp: () => 'Options:\n' + helpMenu(schema),
    safelyPrintSchema: () => {
      // add secrets that changed since they were sourced
      findSecrets('', schema, configs, secrets)

      // list the text of every secret, as is and url encoded
      const secretText = []
      for (const secret of secrets) {
        if (isContainer(secret)) {
          // the loop also visits values added to the set along the way
          for (const key in secret) secrets.add(secret[key])
        } else if (secret && (typeof secret === 'string' || typeof secret === 'number')) {
          secretText.push(String(secret), encodeURIComponent(String(secret).toWellFormed()))
        }
      }

      // mask the longest first in case one secret contains another
      return redactSecrets(schema, configs, secretText.sort((a, b) => b.length - a.length))
    },
    unknownConfigs
  }
  if (Object.isExtensible(configs)) {
    for (const name in features) {
      // a config the schema defines with the same name takes precedence
      if (!Object.hasOwn(configs, name)) {
        Object.defineProperty(configs, name, { value: features[name], writable: true, configurable: true })
      }
    }
  }

  return configs
}

// recursively source every config in the schema
function parseObject (path, schemaObject, context) {
  const { commandLineArgs, rawArgs, sources, logger } = context
  const config = {}

  for (const key in schemaObject) {
    const entry = schemaObject[key]
    const newPath = [...path, key]
    const name = newPath.join('.')

    // user-defined functions run after the rest of this level is sourced. setting the key now keeps the schema's key order
    if (typeof entry === 'function') {
      config[key] = undefined
      continue
    }

    // log an error for a user-defined function placeholder that was never implemented
    if (entry === 'user defined function' || entry === 'user-defined function') {
      logger.error(`Error: Expected user-defined function to be implemented in app level code for schema.${name}...`)
      logger.error('Setting field to null')
      config[key] = null
      continue
    }

    if (!isPlainObject(entry)) {
      logger.error(`Error: schema.${name} must be an object describing a config, a group of configs, or a user-defined function. Setting field to null`)
      config[key] = null
      continue
    }

    if (isGroup(entry)) {
      config[key] = parseObject(newPath, entry, context)
      continue
    }

    // use the first source that sets the config. raw is its value before any typecasting
    let raw
    let value
    for (const source of sources) {
      if (source === 'command line') {
        // parse the flag names too so they match the keys yargs-parser stored
        for (const flag in yargsParser([].concat(entry.commandLineArg ?? []), RAW)) {
          if (flag === '_') continue // positional arguments
          raw ??= rawArgs[flag] ?? commandLineArgs[flag]
          value ??= commandLineArgs[flag] ?? rawArgs[flag]
        }
      } else if (source === 'environment variable') {
        for (const envVar of [].concat(entry.envVar ?? [])) raw ??= process.env[envVar]
      } else {
        // follow the config's path through a custom source
        raw = newPath.reduce((parent, part) => typeof parent === 'object' ? parent?.[part] : undefined, source)
      }
      if (raw !== undefined) break
    }

    // fall back to the default, or to the config's name if it has no default
    if (raw === undefined) raw = entry.default === undefined ? name : entry.default

    // typecast strings that look like numbers or booleans, e.g. '2' -> 2 and 'false' -> false
    value ??= raw
    value = Array.isArray(value) ? value.map(typeCast) : typeCast(value)

    if (entry.values !== undefined) {
      // an enum accepts the raw value or the typecast one. every entry in an array has to be accepted
      const accepted = [raw, value].find(form => [].concat(form).every(item => entry.values.includes(item)))
      if (accepted !== undefined) {
        value = accepted
      } else if (entry.default !== undefined) {
        logger.warn(`Warning: Trying to set config.${name} and found invalid enum value. Setting to default: ${entry.default}`)
        logger.warn(`Accepted values are: ${entry.values.join(', ')}`)
        value = entry.default
      } else {
        logger.error(`Error: Trying to set config.${name} and found invalid enum value and no default found. Set to null`)
        logger.error(`Accepted values are: ${entry.values.join(', ')}`)
        value = null
      }
    } else if (typeof entry.default === 'string' && entry.default !== '') {
      // a config with a non-empty string default isn't typecast
      value = raw
    }

    // copy arrays so changes to the config don't affect the schema or a custom source
    config[key] = Array.isArray(value) ? [...value] : value
  }

  // run user-defined functions
  for (const key in schemaObject) {
    if (typeof schemaObject[key] === 'function') config[key] = schemaObject[key](config)
  }

  return config
}

// recursively collect the configs in a custom source that the schema doesn't define
function findUnknownConfigs (prefix, schemaObject, sourceObject, unknownConfigs) {
  for (const key in sourceObject) {
    const path = prefix + key

    if (Object.hasOwn(schemaObject, key)) {
      if (isGroup(schemaObject[key]) && isPlainObject(sourceObject[key])) {
        findUnknownConfigs(path + '.', schemaObject[key], sourceObject[key], unknownConfigs)
      }
      continue
    }

    // skip undefined values and configs already found in another source
    if (sourceObject[key] === undefined || unknownConfigs.some(unknown => unknown.path === path)) continue

    unknownConfigs.push({ path, suggestions: similarNames(key, Object.keys(schemaObject)) })
  }
}

// list up to 3 candidates that are similar to a name, closest first
function similarNames (name, candidates) {
  return candidates
    .map(candidate => {
      // row[i] is the levenshtein distance between the letters of the name so far and the first i letters of the candidate
      let row = Array.from({ length: candidate.length + 1 }, (_, i) => i)
      for (const letter of name.toLowerCase()) {
        const nextRow = [row[0] + 1]
        for (let i = 1; i <= candidate.length; i++) {
          nextRow[i] = Math.min(row[i] + 1, nextRow[i - 1] + 1, row[i - 1] + (letter === candidate[i - 1].toLowerCase() ? 0 : 1))
        }
        row = nextRow
      }
      return { candidate, distance: row.at(-1) }
    })
    // allow more typos in longer names
    .filter(({ candidate, distance }) => distance <= Math.max(1, Math.floor(Math.max(name.length, candidate.length) / 3)))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, 3)
    .map(({ candidate }) => candidate)
}

// recursively build the help menu line of every config in the schema that has a command line argument
function helpMenu (schemaObject) {
  let menu = ''
  for (const key in schemaObject) {
    const entry = schemaObject[key]
    if (isGroup(entry)) {
      menu += helpMenu(entry)
    } else if (entry?.commandLineArg !== undefined) {
      // list the shortest names first and line up the descriptions
      const names = [].concat(entry.commandLineArg).sort((a, b) => a.length - b.length).join(', ')
      menu += `  ${names} `.padEnd(30) + (entry.description ?? entry.desc ?? '')

      if (entry.default !== undefined) {
        let defaultValue = entry.default
        if (entry.secret) defaultValue = SECRET_MASK
        else if (typeof defaultValue === 'object') defaultValue = JSON.stringify(defaultValue)
        menu += ` (default: ${defaultValue})`
      }
      menu += '\n'
    }
  }
  return menu
}

// recursively collect the value of every secret in a config
function findSecrets (prefix, schemaObject, configObject, secrets) {
  for (const key in schemaObject) {
    const entry = schemaObject[key]
    const path = prefix + key
    const value = configObject?.[key]
    if (isGroup(entry)) findSecrets(path + '.', entry, value, secrets)
    // skip secrets that aren't set, which have their own path as their value
    else if (entry?.secret && value !== path) secrets.add(value)
  }
}

// recursively copy a config, masking every config marked secret. in anything the schema doesn't describe, e.g. what user-defined functions return, only the text of those secrets is masked
function redactSecrets (schemaObject, configObject, secretText, copies = new Map()) {
  const redacted = Array.isArray(configObject) ? [] : {}
  copies.set(configObject, redacted)
  for (const key in configObject) {
    const entry = schemaObject?.[key]
    const value = configObject[key]
    redacted[key] = value

    if (isGroup(entry) && isPlainObject(value)) {
      redacted[key] = redactSecrets(entry, value, secretText, copies)
    } else if (isPlainObject(entry) && !isGroup(entry)) {
      if (entry.secret) redacted[key] = SECRET_MASK
    } else if (isContainer(value)) {
      // copy each object once since they can be circular
      redacted[key] = copies.get(value) ?? redactSecrets(undefined, value, secretText, copies)
    } else if (typeof value === 'string' || typeof value === 'number' || value instanceof URL) {
      const text = secretText.reduce((text, secret) => text.replaceAll(secret, SECRET_MASK), String(value))
      if (text !== String(value)) redacted[key] = text
    }
  }
  return redacted
}

// typecast a string that looks like a number or boolean
function typeCast (value) {
  if (typeof value !== 'string') return value

  // integers too large for a number to hold exactly stay strings
  if (/^-?\d+(\.\d+)?$/.test(value) && Number.isSafeInteger(Math.trunc(value))) return Number(value)

  if (/^(true|false)$/i.test(value)) return value.toLowerCase() === 'true'
  return value
}

// check if a schema entry is a group of configs
function isGroup (entry) {
  if (!isPlainObject(entry)) return false

  // these are only objects or functions when they are the names of configs in a group
  if ([entry.description, entry.desc, entry.secret, entry.values].some(item => isPlainObject(item) || typeof item === 'function')) return true

  // a config is empty, only has a secret flag, or has any other metadata
  return Object.keys(entry).some(key => key !== 'secret') &&
    ['default', 'commandLineArg', 'envVar', 'description', 'desc', 'values'].every(key => entry[key] === undefined)
}

// check if a value is an object other than null or an array
function isPlainObject (value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// check if a value is an array or an object that isn't an instance of a class, e.g. a date
function isContainer (value) {
  return Array.isArray(value) || (isPlainObject(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value)))
}

module.exports = sourceConfigs
