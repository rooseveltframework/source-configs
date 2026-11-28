const Logger = require('roosevelt-logger')
const yargsParser = require('yargs-parser')

// what printHelp and safelyPrintSchema show in place of a config marked secret
const SECRET_MASK = '********'

function sourceConfigs (schema, config) {
  // ensure config is an object
  config = config || {}

  // set default source priority when unset without altering the caller's config object
  const sources = config.sources || [
    'command line',
    'environment variable'
  ]

  // setup the logger
  const logger = new Logger({
    params: {
      disable: ['SILENT_MODE'] // disable logging during tests
    }
  })

  // disable logging if config turns it off
  if (config.logging === false) {
    logger.disableLogging()
  }

  // parse cli args
  const commandLineArgs = yargsParser(process.argv.slice(2))

  // build the configuration
  let configs = parseObject('', schema, commandLineArgs, sources, logger)

  // warn about configs supplied by a custom source object that the schema doesn't define, e.g. misspellings
  const unknownConfigs = config.suggestions === false ? [] : findUnknownConfigs(schema, sources)
  for (const unknown of unknownConfigs) {
    if (unknown.suggestions.length) logger.warn('Warning: Trying to set config.' + unknown.path + ', but the schema does not define that config. Did you mean: ' + unknown.suggestions.join(', ') + '?')
    else logger.warn('Warning: Trying to set config.' + unknown.path + ', but the schema does not define that config.')
  }

  // run transformation on config if function is in use
  if (typeof config.transform === 'function') {
    const transformed = config.transform(configs, commandLineArgs)
    if (transformed !== undefined) {
      configs = transformed
    }
  }

  const printHelp = function () {
    return 'Options:\n' + helpLines(schema).join('')
  }

  const safelyPrintSchema = function () {
    return redactSecrets(schema, configs)
  }

  // expose the features as non-enumerable properties of the config this call produced
  const features = { commandLineArgs, yargsParser, printHelp, safelyPrintSchema, unknownConfigs }
  if (typeof configs === 'object' && configs !== null) {
    for (const name in features) {
      // a config the schema defines with the same name takes precedence
      if (!Object.hasOwn(configs, name)) {
        Object.defineProperty(configs, name, { value: features[name], writable: true, configurable: true })
      }
    }
  }

  return configs
}

// build the help menu lines for every config in the schema that listens for a command line argument, including nested ones
function helpLines (schemaObject) {
  const lines = []
  for (const configName in schemaObject) {
    const item = schemaObject[configName]
    if (!isPlainObject(item)) continue
    if (!isPrimitive(item)) {
      lines.push(...helpLines(item))
      continue
    }
    if (item.commandLineArg === undefined) continue

    let line = '  '
    if (isNameList(item.commandLineArg)) {
      const args = item.commandLineArg.slice()
      args.sort((a, b) => a.length - b.length)
      line += args.join(', ')
    } else {
      line += item.commandLineArg
    }
    if (line.length < 30) {
      line += ' '.repeat(30 - line.length)
    }
    // accept both description and its desc alias
    const description = typeof item.description === 'string' ? item.description : item.desc
    if (description !== undefined) {
      line += description
    }
    if (item.default !== undefined) {
      line += ` (default: ${formatDefault(item)})`
    }
    lines.push(line + '\n')
  }
  return lines
}

// render a config's default for the help menu, hiding it when the config is secret
function formatDefault (item) {
  if (item.secret) return SECRET_MASK
  if (typeof item.default === 'object' && item.default !== null) return JSON.stringify(item.default)
  return String(item.default)
}

// copy a config, masking every value the schema marks secret at any depth
function redactSecrets (schemaObject, configObject) {
  const redacted = {}
  for (const key in configObject) {
    const val = configObject[key]
    const schemaEntry = isPlainObject(schemaObject) ? schemaObject[key] : undefined
    if (isPlainObject(schemaEntry) && isPrimitive(schemaEntry)) {
      redacted[key] = schemaEntry.secret ? SECRET_MASK : val
    } else if (isPlainObject(schemaEntry) && isPlainObject(val)) {
      redacted[key] = redactSecrets(schemaEntry, val)
    } else {
      redacted[key] = val
    }
  }
  return redacted
}

// get a value from a config object by its period-delimited path
function getFromConfig (data, path) {
  let pointer = data
  const sections = path.split('.')
  let i = 0
  while (i < sections.length) {
    // stop when there is no object to walk into, including null
    if (pointer === null || typeof pointer !== 'object') return undefined
    pointer = pointer[sections[i]]
    if (pointer === undefined) break
    i++
  }
  return pointer
}

// recursive function to go through config schema and generate configuration
function parseObject (path, obj, commandLineArgs, sources, logger) {
  const config = {}
  const userDefinedFunctions = []

  for (const key in obj) {
    const newPath = path === '' ? key : path + '.' + key
    const entry = obj[key]

    // log an error for a user-defined function placeholder that was never implemented
    if (entry === 'user defined function' || entry === 'user-defined function') {
      logger.error(`Error: Expected user-defined function to be implemented in app level code for schema.${newPath}...`)
      logger.error('Setting field to null')
      config[key] = null
      continue
    } else if (typeof entry === 'function') {
      // run user-defined functions after the rest of this level is sourced. the key is claimed now to keep the schema's key order
      config[key] = undefined
      userDefinedFunctions.push(key)
      continue
    } else if (!isPlainObject(entry)) {
      logger.error(`Error: schema.${newPath} must be an object describing a config, a group of configs, or a user-defined function. Setting field to null`)
      config[key] = null
      continue
    }

    // recurse if the current object is not a primitive (has 'desc', 'envVar', 'default' fields)
    if (!isPrimitive(entry)) {
      config[key] = parseObject(newPath, entry, commandLineArgs, sources, logger)
    } else {
      // grab the config result from command line args, environment variables, or defaults
      let configResult = checkConfig(newPath, entry, commandLineArgs, sources)

      // typecast the strings in an array, e.g. ['2', 'false'] -> [2, false], leaving entries that are not strings as they are
      if (Array.isArray(configResult)) {
        configResult = configResult.map(arrayEntry => typeof arrayEntry === 'string' ? typeCastEntry(arrayEntry) : arrayEntry)
      }

      // typecast strings that could be numbers or booleans ('2' -> 2, 'false' -> false) unless the default is a non-empty string. an empty string default is typecast like no default
      if (typeof configResult === 'string' && !(typeof entry.default === 'string' && entry.default !== '')) {
        configResult = typeCastEntry(configResult)
      }

      // if value is an enum, make sure it is valid. this runs after typecasting so '8081' matches 8081
      if (entry.values !== undefined) {
        configResult = checkEnum(newPath, configResult, entry, logger)
      }

      config[key] = configResult
    }
  }

  for (const key of userDefinedFunctions) {
    config[key] = obj[key](config)
  }

  return config
}

// try getting config item from various locations
function checkConfig (path, configObject, commandLineArgs, sources) {
  let value

  for (const source of sources) {
    const sourceName = typeof source === 'string' ? source : source?.name

    if (sourceName === 'command line' || sourceName === 'commandLineArg') {
      value = fromCommandLine(configObject.commandLineArg, commandLineArgs)
    } else if (sourceName === 'environment variable' || sourceName === 'envVar') {
      value = fromEnvironment(configObject.envVar)
    } else if (typeof source === 'object' && source !== null) {
      // handle custom type
      value = getFromConfig(source, path)
    }

    if (value !== undefined) break
  }

  // if no value was set try to use the default
  if (value === undefined && configObject.default !== undefined) {
    value = configObject.default
  }

  // if value is still not set make it the config's name
  if (value === undefined) {
    value = path
  }

  return value
}

// look up a config's command line argument(s)
function fromCommandLine (names, commandLineArgs) {
  if (names === undefined) return undefined
  // parse the names the same way the command line was parsed so they match the keys yargs-parser stored
  const parsedArgs = yargsParser(isNameList(names) ? names : [names])
  for (const arg in parsedArgs) {
    if (arg !== '_' && commandLineArgs[arg] !== undefined) return commandLineArgs[arg]
  }
  return undefined
}

// look up a config's environment variable(s)
function fromEnvironment (names) {
  if (names === undefined) return undefined
  for (const envVar of isNameList(names) ? names : [names]) {
    if (Object.hasOwn(process.env, envVar)) return process.env[envVar]
  }
  return undefined
}

// type cast strings into the correct type (string -> number, boolean)
function typeCastEntry (entryString) {
  if (entryString.match(/^-?\d+(\.\d+)?$/)) {
    // number, including negatives and decimals
    return Number(entryString)
  } else if (['true', 'false'].includes(entryString.toLowerCase())) {
    // boolean
    return entryString.toLowerCase() === 'true'
  } else {
    // string
    return entryString
  }
}

// check if the configResult is valid with the configObject's accepted values. an array is valid when the values list it as a whole or list every one of its entries
function checkEnum (path, configResult, configObject, logger) {
  const valid = configObject.values.includes(configResult) ||
    (Array.isArray(configResult) && configResult.every(entry => configObject.values.includes(entry)))

  if (!valid) {
    if (configObject.default !== undefined) {
      logger.warn('Warning: Trying to set config.' + path + ' and found invalid enum value. Setting to default: ' + configObject.default)
      logger.warn('Accepted values are: ' + configObject.values.join(', '))
      configResult = configObject.default
    } else {
      logger.error('Error: Trying to set config.' + path + ' and found invalid enum value and no default found. Set to null')
      logger.error('Accepted values are: ' + configObject.values.join(', '))
      configResult = null
    }
  }

  return configResult
}

// find configs supplied by custom source objects that the schema does not define. built-in sources are skipped
function findUnknownConfigs (schema, sources) {
  const unknownConfigs = []
  const seen = new Set()

  for (const source of sources) {
    // skip the built-in sources, including the object form that merely names one
    if (!isPlainObject(source)) continue
    if (source.name === 'commandLineArg' || source.name === 'envVar') continue

    walkSource('', schema, source, unknownConfigs, seen)
  }

  return unknownConfigs
}

// recursive function to walk a custom source object alongside the schema looking for configs the schema does not define
function walkSource (path, schemaObject, sourceObject, unknownConfigs, seen) {
  for (const key in sourceObject) {
    // skip undefined values
    if (sourceObject[key] === undefined) continue

    const newPath = path === '' ? key : path + '.' + key

    if (!Object.hasOwn(schemaObject, key)) {
      if (seen.has(newPath)) continue
      seen.add(newPath)
      unknownConfigs.push({ path: newPath, suggestions: suggestConfigs(key, Object.keys(schemaObject)) })
      continue
    }

    const schemaEntry = schemaObject[key]

    // skip user-defined functions and primitives, including primitives whose default is an object
    if (!isPlainObject(schemaEntry) || isPrimitive(schemaEntry)) continue

    if (isPlainObject(sourceObject[key])) {
      walkSource(newPath, schemaEntry, sourceObject[key], unknownConfigs, seen)
    }
  }
}

// find the configs a misspelling most likely meant
function suggestConfigs (name, candidates) {
  return candidates
    .map(candidate => {
      return { candidate, distance: levenshteinDistance(name.toLowerCase(), candidate.toLowerCase()) }
    })
    // allow more typos for longer words
    .filter(({ candidate, distance }) => distance <= Math.max(1, Math.floor(Math.max(name.length, candidate.length) / 3)))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, 3)
    .map(({ candidate }) => candidate)
}

// calculate the Levenshtein distance between two strings: how many single character insertions, deletions, or substitutions it takes to turn one into the other
function levenshteinDistance (a, b) {
  if (a === b) return 0

  // keep only the previous and current rows of the distance matrix
  let previousRow = []
  let currentRow = []
  for (let i = 0; i <= b.length; i++) previousRow[i] = i

  for (let i = 1; i <= a.length; i++) {
    currentRow[0] = i
    for (let j = 1; j <= b.length; j++) {
      const substitutionCost = a[i - 1] === b[j - 1] ? 0 : 1
      currentRow[j] = Math.min(
        previousRow[j] + 1, // deletion
        currentRow[j - 1] + 1, // insertion
        previousRow[j - 1] + substitutionCost // substitution
      )
    }
    const swap = previousRow
    previousRow = currentRow
    currentRow = swap
  }

  return previousRow[b.length]
}

// check if a configObject is a primitive, meaning it is empty or has config metadata such as default, commandLineArg, description, values, or envVar
function isPrimitive (configObject) {
  return typeof configObject.description !== 'object' && // a description that is an object is a nested config, not metadata
    typeof configObject.desc !== 'object' && // same for desc
    (Object.keys(configObject).length === 0 ||
    configObject.default !== undefined ||
    configObject.commandLineArg !== undefined ||
    configObject.description !== undefined ||
    configObject.desc !== undefined ||
    configObject.values !== undefined ||
    configObject.envVar !== undefined)
}

// check if a schema's commandLineArg or envVar lists several names rather than naming one. only the first entry is examined
function isNameList (schemaValue) {
  return Array.isArray(schemaValue) && (typeof schemaValue[0]) === 'string'
}

// check if a value is a plain object rather than a function, scalar, null, or array. in a schema, only these can describe a config or a group of configs
function isPlainObject (value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

module.exports = sourceConfigs
