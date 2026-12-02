import {
  compareStrings,
  type ArchitectureIndexResult,
  type FactSnapshot
} from '@architecture-kit/core-ir'

export function generate(
  facts: FactSnapshot,
  outputs: readonly string[]
): { result: ArchitectureIndexResult; report: string } {
  const entries = facts.entries.filter((row) => row.kind === 'export')
  const modules = outputs.includes('module-index')
    ? entries.map((row) => ({
        package: row.package,
        subpath: row.subpath,
        conditions: row.conditions,
        target: row.target,
        sourceRef: row.sourceRef,
        unresolved: row.source === null
      }))
    : []
  const sources = outputs.includes('source-index')
    ? entries
        .flatMap((row) =>
          row.source
            ? [
                {
                  file: row.source,
                  package: row.package,
                  subpath: row.subpath,
                  conditions: row.conditions
                }
              ]
            : []
        )
        .sort((a, b) => compareStrings(a.file, b.file) || compareStrings(a.subpath, b.subpath))
    : []

  const result: ArchitectureIndexResult = { schemaVersion: 1, modules, sources }
  const lines = ['# Architecture index', '']

  if (outputs.includes('module-index')) {
    // Condense multi-condition rows sharing (package, subpath) into concise single lines
    const condensed = new Map<
      string,
      {
        pkg: string
        subpath: string
        resolvedTargets: Map<string, string[]>
        unresolvedCount: number
      }
    >()
    for (const row of result.modules) {
      const key = `${row.package}\0${row.subpath}`
      let group = condensed.get(key)
      if (!group) {
        group = {
          pkg: row.package,
          subpath: row.subpath,
          resolvedTargets: new Map(),
          unresolvedCount: 0
        }
        condensed.set(key, group)
      }
      const condLabel = row.conditions.length > 0 ? row.conditions.join('/') : 'default'
      if (row.unresolved) {
        group.unresolvedCount += 1
      }
      const list = group.resolvedTargets.get(row.target) ?? []
      list.push(condLabel)
      group.resolvedTargets.set(row.target, list)
    }

    lines.push('## Modules', '')
    for (const group of condensed.values()) {
      const targetParts = [...group.resolvedTargets.entries()].map(
        ([target, conds]) => `\`${target}\` [${conds.join(', ')}]`
      )
      const suffix =
        group.unresolvedCount > 0 ? ` (${group.unresolvedCount} unbuilt dist target(s))` : ''
      lines.push(`- \`${group.pkg}\` \`${group.subpath}\` → ${targetParts.join(' · ')}${suffix}`)
    }
    lines.push('')
  }

  if (outputs.includes('source-index')) {
    const bySource = new Map<string, { pkg: string; subpaths: Set<string>; conds: Set<string> }>()
    for (const row of result.sources) {
      let item = bySource.get(row.file)
      if (!item) {
        item = { pkg: row.package, subpaths: new Set(), conds: new Set() }
        bySource.set(row.file, item)
      }
      item.subpaths.add(row.subpath)
      item.conds.add(row.conditions.length > 0 ? row.conditions.join('/') : 'default')
    }
    lines.push('## Sources', '')
    for (const [file, info] of bySource.entries()) {
      const subs = [...info.subpaths]
        .sort(compareStrings)
        .map((s) => `\`${s}\``)
        .join(', ')
      lines.push(
        `- \`${file}\` → \`${info.pkg}\` ${subs} [${[...info.conds].sort(compareStrings).join(', ')}]`
      )
    }
    lines.push('')
  }

  return { result, report: lines.join('\n') }
}
