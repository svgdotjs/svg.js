// Moves the [Unreleased] entries of CHANGELOG.md to the version being released.
// `pnpm version` runs it through the preversion and version scripts, so the
// changelog lands in the release commit:
//
//   node .github/scripts/changelog.mjs check        fails if nothing is unreleased
//   node .github/scripts/changelog.mjs release      [Unreleased] becomes [<version>]
//   node .github/scripts/changelog.mjs notes 3.2.9  prints the entries of 3.2.9
import { readFileSync, writeFileSync } from 'node:fs'

const file = new URL('../../CHANGELOG.md', import.meta.url)
const changelog = readFileSync(file, 'utf8')
const [command, version = process.env.npm_package_version] =
  process.argv.slice(2)

// The entries below a version heading, up to the next heading
const entries = (name) => {
  const heading = `\n## [${name}]\n`
  const start = changelog.indexOf(heading)
  if (start === -1) return ''

  const section = changelog.slice(start + heading.length)
  const end = section.search(/\n## \[|\n\[[^\]]+\]: /)
  return (end === -1 ? section : section.slice(0, end)).trim()
}

if (command === 'check') {
  if (!entries('Unreleased')) {
    console.error('CHANGELOG.md has no [Unreleased] entries to release')
    process.exit(1)
  }
} else if (command === 'release') {
  writeFileSync(
    file,
    changelog
      .replace('\n## [Unreleased]\n', `\n## [${version}]\n`)
      // Link the new version above the link of the previous one
      .replace(
        /^\[\d+\.\d+\.\d+\]: /m,
        (link) =>
          `[${version}]: https://github.com/svgdotjs/svg.js/releases/tag/${version}\n${link}`
      )
  )
} else if (command === 'notes') {
  console.log(entries(version))
} else {
  console.error(
    'Usage: changelog.mjs check | release [version] | notes [version]'
  )
  process.exit(1)
}
