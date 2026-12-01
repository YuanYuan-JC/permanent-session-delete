#!/usr/bin/env node
/**
 * Add or refresh one version entry in `market/index.json` from the current
 * package manifest and git checkout.
 *
 * Usage:
 *   node scripts/sync-market-index.mjs                 # current version at HEAD
 *   node scripts/sync-market-index.mjs --version 1.0.1 --commit <sha>
 *   node scripts/sync-market-index.mjs --check         # verify, write nothing
 *
 * The index uses a `git` source, so no npm publication is involved: the entry
 * pins the exact commit the Plugin Manager installs.
 */

import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const INDEX = join(root, 'market', 'index.json')

/** Parsed CLI arguments. */
const argv = process.argv.slice(2)
function option(name, fallback) {
  const at = argv.indexOf(`--${name}`)
  if (at === -1) return fallback
  const value = argv[at + 1]
  if (value === undefined || value.startsWith('--')) throw new Error(`--${name} needs a value`)
  return value
}
const checkOnly = argv.includes('--check')

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const version = option('version', pkg.version)
// Default to the release tag so `--check` keeps comparing the index entry
// against the code commit, not against a later index-only merge commit.
const commit = option('commit', taggedCommit(version) ?? git('rev-parse', 'HEAD'))
const timestamp = Number(option('timestamp', git('log', '-1', '--format=%ct', commit) || Math.floor(Date.now() / 1000)))

if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) throw new Error(`not a SemVer version: ${version}`)
if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error(`not a 40-hex commit: ${commit}`)
if (!Number.isInteger(timestamp) || timestamp <= 0) throw new Error(`not a Unix timestamp: ${timestamp}`)
if (pkg.engines?.dsh === undefined) throw new Error('package.json has no engines.dsh range')

const index = JSON.parse(readFileSync(INDEX, 'utf8'))
const repository = String(pkg.repository?.url ?? '').replace(/^git\+/, '').replace(/\.git$/, '')
if (!/^https:\/\/[^/]+\/[^/]+\/[^/]+$/.test(repository)) throw new Error(`not a repository URL: ${repository}`)
const rawIcon = repository
  .replace('https://github.com/', 'https://raw.githubusercontent.com/')
  + `/v${version}/icon.svg`

const plugin = index.plugins.find(candidate => candidate.name === pkg.name)
if (plugin === undefined) throw new Error(`index has no plugin entry named ${pkg.name}`)

const existing = plugin.versions.find(candidate => candidate.version === version)
if (checkOnly) {
  if (existing === undefined) {
    console.error(`MISSING: ${pkg.name}@${version} is not in market/index.json`)
    process.exit(1)
  }
  if (existing.source?.commit !== commit) {
    console.error(`STALE: ${pkg.name}@${version} pins ${existing.source?.commit}, expected ${commit}`)
    process.exit(1)
  }
  console.log(`OK: ${pkg.name}@${version} -> ${commit}`)
  process.exit(0)
}

const entry = {
  version,
  publishTimestamp: timestamp,
  source: { type: 'git', url: repository, commit },
  engines: { dsh: pkg.engines.dsh },
}
if (existing === undefined) plugin.versions.push(entry)
else Object.assign(existing, entry)
plugin.versions.sort((a, b) => compareSemver(b.version, a.version))

plugin.icon = rawIcon
plugin.repository = { url: repository }
if (pkg.homepage !== undefined) plugin.homepage = pkg.homepage
if (pkg.description !== undefined) writeLocalized(plugin, 'description', pkg.description)
const en = locale('en')
const zh = locale('zh')
if (plugin.title === undefined && zh?.meta?.title !== undefined) {
  plugin.title = { en: en?.meta?.title ?? zh.meta.title, zh: zh.meta.title }
}
if (plugin.description === undefined && zh?.meta?.description !== undefined) {
  plugin.description = { en: en?.meta?.description ?? zh.meta.description, zh: zh.meta.description }
}
if (Array.isArray(pkg.keywords)) plugin.metadata.keywords = [...pkg.keywords]

writeFileSync(INDEX, `${JSON.stringify(index, null, 2)}\n`, 'utf8')
console.log(`updated market/index.json: ${pkg.name}@${version} -> ${commit}`)

/**
 * Commit named by the release tag for one version, when that tag exists.
 * @param {string} version - package version.
 * @returns {string | undefined} peeled commit SHA.
 */
function taggedCommit(version) {
  try {
    return git('rev-list', '-n', '1', `v${version}`)
  } catch {
    return undefined
  }
}

/**
 * Run one git command in the repository root.
 * @param {...string} args - command and arguments.
 * @returns {string} trimmed stdout.
 */
function git(...args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
}

/**
 * Read one locale file as JSON.
 * @param {string} language - locale file basename.
 * @returns {object | undefined} parsed document.
 */
function locale(language) {
  try {
    return JSON.parse(readFileSync(join(root, 'locale', `${language}.json`), 'utf8'))
  } catch {
    return undefined
  }
}

/**
 * Copy a plain-text description into a localized field, keeping an existing
 * object form when one is already present.
 * @param {object} plugin - market plugin entry.
 * @param {string} field - field name.
 * @param {string} text - fallback text.
 */
function writeLocalized(plugin, field, text) {
  if (plugin[field] === undefined) plugin[field] = text
}

/**
 * Compare two SemVer strings, including a prerelease suffix.
 * @param {string} a - left version.
 * @param {string} b - right version.
 * @returns {number} positive when a is newer.
 */
function compareSemver(a, b) {
  const parse = value => {
    const [core, pre] = value.split('-')
    return { nums: core.split('.').map(Number), pre: pre === undefined ? [] : pre.split('.') }
  }
  const left = parse(a)
  const right = parse(b)
  for (let i = 0; i < 3; i += 1) {
    if (left.nums[i] !== right.nums[i]) return left.nums[i] - right.nums[i]
  }
  if (left.pre.length === 0 && right.pre.length === 0) return 0
  if (left.pre.length === 0) return 1
  if (right.pre.length === 0) return -1
  for (let i = 0; i < Math.max(left.pre.length, right.pre.length); i += 1) {
    const l = left.pre[i]
    const r = right.pre[i]
    if (l === undefined) return -1
    if (r === undefined) return 1
    const ln = /^\d+$/.test(l)
    const rn = /^\d+$/.test(r)
    if (ln && rn) {
      if (Number(l) !== Number(r)) return Number(l) - Number(r)
    } else if (ln !== rn) return ln ? -1 : 1
    else if (l !== r) return l < r ? -1 : 1
  }
  return 0
}
