import { isPathLetter } from '../modules/core/regex.js'
import Point from '../types/Point.js'

const segmentParameters = {
  M: 2,
  L: 2,
  H: 1,
  V: 1,
  C: 6,
  S: 4,
  Q: 4,
  T: 2,
  A: 7,
  Z: 0
}

const pathHandlers = {
  M: function (c, p, p0) {
    p.x = p0.x = c[0]
    p.y = p0.y = c[1]

    return ['M', p.x, p.y]
  },
  L: function (c, p) {
    p.x = c[0]
    p.y = c[1]
    return ['L', c[0], c[1]]
  },
  H: function (c, p) {
    p.x = c[0]
    return ['H', c[0]]
  },
  V: function (c, p) {
    p.y = c[0]
    return ['V', c[0]]
  },
  C: function (c, p) {
    p.x = c[4]
    p.y = c[5]
    return ['C', c[0], c[1], c[2], c[3], c[4], c[5]]
  },
  S: function (c, p) {
    p.x = c[2]
    p.y = c[3]
    return ['S', c[0], c[1], c[2], c[3]]
  },
  Q: function (c, p) {
    p.x = c[2]
    p.y = c[3]
    return ['Q', c[0], c[1], c[2], c[3]]
  },
  T: function (c, p) {
    p.x = c[0]
    p.y = c[1]
    return ['T', c[0], c[1]]
  },
  Z: function (c, p, p0) {
    p.x = p0.x
    p.y = p0.y
    return ['Z']
  },
  A: function (c, p) {
    p.x = c[5]
    p.y = c[6]
    return ['A', c[0], c[1], c[2], c[3], c[4], c[5], c[6]]
  }
}

const mlhvqtcsaz = 'mlhvqtcsaz'.split('')

for (let i = 0, il = mlhvqtcsaz.length; i < il; ++i) {
  pathHandlers[mlhvqtcsaz[i]] = (function (i) {
    return function (c, p, p0) {
      if (i === 'H') c[0] = c[0] + p.x
      else if (i === 'V') c[0] = c[0] + p.y
      else if (i === 'A') {
        c[5] = c[5] + p.x
        c[6] = c[6] + p.y
      } else {
        for (let j = 0, jl = c.length; j < jl; ++j) {
          c[j] = c[j] + (j % 2 ? p.y : p.x)
        }
      }

      return pathHandlers[i](c, p, p0)
    }
  })(mlhvqtcsaz[i].toUpperCase())
}

// Scan one number at a time so that only arc flags need special handling.
function numberEnd(d, index) {
  if (d[index] === '+' || d[index] === '-') ++index
  let pointSeen = false
  let hasExponent = false

  while (index < d.length) {
    const code = d.charCodeAt(index)
    if (code >= 48 && code <= 57) {
      ++index
    } else if (code === 46 && !pointSeen && !hasExponent) {
      // A second decimal point or one after an exponent starts the next number.
      pointSeen = true
      ++index
    } else if (code === 69 || code === 101) {
      // A sign immediately after E or e belongs to the exponent.
      hasExponent = true
      ++index
      if (d[index] === '+' || d[index] === '-') ++index
    } else {
      break
    }
  }
  return index
}

function isDelimiter(token) {
  return (
    token === ' ' ||
    token === ',' ||
    token === '\t' ||
    token === '\n' ||
    token === '\r' ||
    token === '\f'
  )
}

export function pathParser(d, toAbsolute = true) {
  if (!d) return []

  const segments = []
  const p = new Point()
  const p0 = new Point()
  let index = 0
  let command
  let type

  while (index < d.length) {
    const token = d[index]
    if (isDelimiter(token)) {
      ++index
      continue
    }

    if (isPathLetter.test(token)) {
      command = token
      ++index
    } else if (!command || type === 'Z') {
      break
    } else if (command === 'M') {
      // Additional coordinate pairs after a moveto are implicit lineto commands
      command = 'L'
    } else if (command === 'm') {
      command = 'l'
    }

    type = command.toUpperCase()
    const count = segmentParameters[type]
    const params = []
    for (let i = 0; i < count; ++i) {
      while (isDelimiter(d[index])) ++index

      // In 0110 the flags are 0 and 1, then x is 10.
      if (type === 'A' && (i === 3 || i === 4)) {
        const flag = d[index++]
        if (flag !== '0' && flag !== '1') return segments
        params.push(flag === '1' ? 1 : 0)
        continue
      }

      // Keep completed segments if this one is incomplete or invalid.
      const start = index
      index = numberEnd(d, index)
      if (index === start) return segments
      const value = Number(d.slice(start, index))
      if (!Number.isFinite(value)) return segments
      params.push(value)
    }

    segments.push(
      toAbsolute ? pathHandlers[command](params, p, p0) : [command, ...params]
    )
  }
  return segments
}
