import { readFileSync, writeFileSync } from 'node:fs'

const baseline = JSON.parse(readFileSync('/tmp/lg-verify/feat/tests/fixtures/dom-baseline.json', 'utf8'))
const actual = JSON.parse(readFileSync('/tmp/lg-verify/out/snap-feat.json', 'utf8'))

const clone = (v) => JSON.parse(JSON.stringify(v))

function removeGlobalGlassSwitch(node) {
  if (node === null || typeof node !== 'object') return node
  if (Array.isArray(node)) return node.map(removeGlobalGlassSwitch)
  if (Array.isArray(node.children)) {
    node.children = node.children.filter((child) => {
      if (child && typeof child === 'object' && child.tag === 'div' && child.attributes?.class === 'vx-switch-row') {
        const text = JSON.stringify(child)
        if (text.includes('全局界面玻璃')) return false
      }
      return true
    }).map(removeGlobalGlassSwitch)
  }
  for (const key of Object.keys(node)) {
    if (key === 'children' || key === 'attributes') continue
    node[key] = removeGlobalGlassSwitch(node[key])
  }
  return node
}

function canonicalize(node) {
  if (node === null || typeof node !== 'object') return node
  if (Array.isArray(node)) return node.map(canonicalize)
  if (Array.isArray(node.children)) {
    // Host registers settings nav plugins asynchronously; order is not a branch change.
    const allPluginRows = node.children.length > 1 && node.children.every((c) => c && typeof c === 'object' && typeof c.attributes?.['data-plugin'] === 'string')
    if (allPluginRows) node.children.sort((a, b) => a.attributes['data-plugin'].localeCompare(b.attributes['data-plugin']))
    node.children = node.children.map(canonicalize)
  }
  for (const key of Object.keys(node)) {
    if (key === 'children' || key === 'attributes') continue
    node[key] = canonicalize(node[key])
  }
  return node
}

function stripExpectedNoise(node, state) {
  if (node === null || typeof node !== 'object') return node
  if (Array.isArray(node)) return node.map((n) => stripExpectedNoise(n, state))
  if (node.attributes) {
    for (const key of Object.keys(node.attributes)) {
      if (key === 'style') delete node.attributes[key]
      if (key.startsWith('data-vx-glass')) delete node.attributes[key]
    }
  }
  if (typeof node.children === 'string') {
    node.children = node.children.replace(/3,9\d\d 字节 · 已开始下载/, '<EXPORT_BYTES> 字节 · 已开始下载')
  }
  if (Array.isArray(node.children)) node.children = node.children.map((c) => stripExpectedNoise(c, state))
  if (typeof node === 'string') return node.replace(/3,9\d\d 字节 · 已开始下载/, '<EXPORT_BYTES> 字节 · 已开始下载')
  for (const key of Object.keys(node)) {
    if (key === 'attributes' || key === 'children') continue
    node[key] = stripExpectedNoise(node[key], state)
  }
  return node
}

function diff(a, b, path = '', out = []) {
  if (a === b) return out
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') {
    out.push({ path, expected: a, actual: b })
    return out
  }
  if (Array.isArray(a) !== Array.isArray(b)) { out.push({ path, expected: a, actual: b }); return out }
  if (Array.isArray(a)) {
    if (a.length !== b.length) out.push({ path: `${path}.length`, expected: a.length, actual: b.length })
    for (let i = 0; i < Math.min(a.length, b.length); i++) diff(a[i], b[i], `${path}[${i}]`, out)
    return out
  }
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) diff(a[k], b[k], path === '' ? k : `${path}.${k}`, out)
  return out
}

let total = 0
const report = {}
for (const state of Object.keys(baseline.snapshots)) {
  const expected = stripExpectedNoise(canonicalize(removeGlobalGlassSwitch(clone(baseline.snapshots[state]))), state)
  const got = stripExpectedNoise(canonicalize(clone(actual.snapshots[state])), state)
  // export flake: compare text-insensitively on the byte counter
  const diffs = diff(expected, got)
  if (diffs.length > 0) {
    report[state] = diffs.slice(0, 10)
    total += diffs.length
    console.log(state, diffs.length, JSON.stringify(diffs.slice(0, 3)))
  }
}
console.log('states', Object.keys(baseline.snapshots).length, 'unexplained structural/text diffs after removing deleted switch + glass attrs/style + plugin-order + export-byte flake:', total)
writeFileSync('/tmp/lg-verify/out/dom-structure-verify.json', JSON.stringify({ total, report }, null, 2))
