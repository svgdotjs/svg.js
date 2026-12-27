// Parse unit value
export const numberAndUnit =
  /^([+-]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?)([a-z%]*)$/i

// Parse hex value
export const hex = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i

// Parse rgb value (comma or space separated numbers or percentages).
// Each number can only be matched one way, so failing inputs fail fast (no ReDoS)
export const rgb =
  /^rgb\(\s*(\d+(?:\.\d+)?%?|\.\d+%?)[\s,]+(\d+(?:\.\d+)?%?|\.\d+%?)[\s,]+(\d+(?:\.\d+)?%?|\.\d+%?)\s*\)$/

// Parse reference id
export const reference = /^(#[^\s]+)$/

// splits a transformation chain
export const transforms = /\)\s*,?\s*/

// Whitespace
export const whitespace = /\s/g

// Test hex value
export const isHex = /^#[a-f0-9]{3}$|^#[a-f0-9]{6}$/i

// Test rgb value
export const isRgb = rgb

// Test for blank string
export const isBlank = /^(\s+)?$/

// Test for numeric string
export const isNumber = /^[+-]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?$/i

// Find all numbers in a list, they do not need a separator (e.g. 10-20)
export const numbers = /[+-]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?/gi

// Test for image url
export const isImage = /\.(jpg|jpeg|png|gif|svg)(\?[^=]+.*)?/i

// split at whitespace and comma
export const delimiter = /[\s,]+/

// Test for path letter
export const isPathLetter = /[MLHVCSQTAZ]/i
