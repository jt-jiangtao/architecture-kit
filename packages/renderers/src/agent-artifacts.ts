import {
  compareStrings,
  type ArchitectureCheckResult,
  type ArchitectureGraph,
  type ArchitectureModuleNode,
  type ChangeContextResult
} from '@architecture-kit/core-ir'

export function renderLlmsTxt(graph: ArchitectureGraph): { llmsTxt: string; llmsFullTxt: string } {
  const modById = new Map(graph.modules.map((m) => [m.id, m]))
  const domains = [...graph.domains].sort((a, b) => compareStrings(a.id, b.id))

  const shortLines: string[] = [
    '# Architecture Kit Index',
    '',
    `> Mode: ${graph.mode} · Revision: ${graph.revision}${graph.dirty ? ' (dirty)' : ''} · Modules: ${graph.modules.length}`,
    '> Pre-edit context: `architecture-kit architecture context <file...>` · Per-module cards: `/agent/modules/<id>.md`',
    ''
  ]

  const fullLines: string[] = [
    '# Architecture Kit Full Reference',
    '',
    `> Mode: ${graph.mode} · Revision: ${graph.revision}${graph.dirty ? ' (dirty)' : ''} · Modules: ${graph.modules.length}`,
    ''
  ]

  // Handle graphs where domains weren't explicitly pre-populated
  const orderedGroups =
    domains.length > 0
      ? domains.map((d) => ({
          title: `${d.title} (${d.id})`,
          mods: d.moduleIds
            .map((id) => modById.get(id))
            .filter((m): m is ArchitectureModuleNode => Boolean(m))
            .sort((a, b) => compareStrings(a.id, b.id))
        }))
      : [
          {
            title: 'Modules',
            mods: [...graph.modules].sort((a, b) => compareStrings(a.id, b.id))
          }
        ]

  for (const group of orderedGroups) {
    if (group.mods.length === 0) continue
    shortLines.push(`## ${group.title}`, '')
    for (const mod of group.mods) {
      const desc = mod.summary ? `: ${mod.summary.replace(/\s+/g, ' ').trim()}` : ''
      const stats = `[apis:${mod.apis.length}, usedBy:${mod.usedBy.length}]`
      shortLines.push(
        `- [${mod.id}](/modules/${mod.id}/index.html) (\`${mod.name}\` · \`${mod.dir}\`) ${stats}${desc}`
      )

      fullLines.push(`## ${mod.title} (\`${mod.name}\` · id: \`${mod.id}\`)`, '')
      fullLines.push(
        `- Directory: \`${mod.dir}\` (\`${mod.kind.toUpperCase()}\`, domain: \`${mod.domain}\`)`
      )
      if (mod.architectureDoc) fullLines.push(`- Architecture Doc: \`${mod.architectureDoc}\``)
      if (mod.agentsDoc) fullLines.push(`- Scoped Agent Rules: \`${mod.agentsDoc}\``)
      if (mod.summary.trim()) {
        fullLines.push('', mod.summary.trim(), '')
      } else {
        fullLines.push('')
      }

      if (mod.subpaths.length > 0) {
        fullLines.push('### Public Subpaths', '')
        for (const sub of [...mod.subpaths].sort((a, b) => compareStrings(a.subpath, b.subpath))) {
          fullLines.push(
            `- \`${sub.subpath}\` → \`${sub.source ?? sub.target}\` [${sub.conditions.join(', ')}]`
          )
        }
        fullLines.push('')
      }

      if (mod.dependsOn.length > 0 || mod.usedBy.length > 0) {
        fullLines.push('### Dependencies & Consumers', '')
        if (mod.dependsOn.length > 0) {
          fullLines.push(`- Depends on: ${mod.dependsOn.map((d) => `\`${d}\``).join(', ')}`)
        }
        if (mod.usedBy.length > 0) {
          fullLines.push(`- Used by: ${mod.usedBy.map((u) => `\`${u}\``).join(', ')}`)
        }
        fullLines.push('')
      }

      if (mod.rules.length > 0) {
        fullLines.push('### Architecture Guardrails & Verification', '')
        for (const rule of [...mod.rules].sort((a, b) => compareStrings(a.id, b.id))) {
          fullLines.push(`- **${rule.id}** (\`${rule.source}\`): ${rule.summary}`)
        }
        if (mod.verifyCommands.length > 0) {
          fullLines.push(`- Verify: ${mod.verifyCommands.map((c) => `\`${c}\``).join(' · ')}`)
        }
        fullLines.push('')
      }

      if (mod.apis.length > 0) {
        fullLines.push('### Public APIs', '')
        for (const api of [...mod.apis].sort((a, b) => compareStrings(a.id, b.id))) {
          const summarySuffix = api.summary ? ` — ${api.summary}` : ''
          fullLines.push(
            `- \`${api.id}\` (\`${api.signature}\` at ${api.file}:${api.line})${summarySuffix}`
          )
        }
        fullLines.push('')
      }
    }
    shortLines.push('')
  }

  const systemDocs = [...graph.documents]
    .filter((d) => d.kind === 'system')
    .sort((a, b) => compareStrings(a.file, b.file))
  if (systemDocs.length > 0) {
    shortLines.push('## System Guides', '')
    fullLines.push('## System Guides', '')
    for (const doc of systemDocs) {
      const desc = doc.summary ? `: ${doc.summary}` : ''
      shortLines.push(`- [${doc.title}](${doc.route}.html) (\`${doc.file}\`)${desc}`)
      fullLines.push(`- **${doc.title}** (\`${doc.file}\`)${desc}`)
    }
    shortLines.push('')
    fullLines.push('')
  }

  if (graph.decisions.length > 0) {
    shortLines.push('## Architecture Decisions (ADRs)', '')
    fullLines.push('## Decisions', '')
    for (const adr of [...graph.decisions].sort((a, b) => compareStrings(a.id, b.id))) {
      shortLines.push(`- [${adr.id}: ${adr.title}](${adr.route}.html) [${adr.status}]`)
      fullLines.push(
        `- **${adr.id}**: ${adr.title} [${adr.status}] (\`${adr.file}\`)`,
        ...(adr.summary ? [`  ${adr.summary}`] : [])
      )
    }
    shortLines.push('')
    fullLines.push('')
  }

  if (graph.relations.length > 0) {
    fullLines.push('## Component Relations', '')
    for (const rel of [...graph.relations].sort(
      (a, b) => compareStrings(a.from, b.from) || compareStrings(a.to, b.to)
    )) {
      fullLines.push(`- \`${rel.from}\` -> \`${rel.to}\` (${rel.kinds.join(', ')})`)
    }
    fullLines.push('')
  }

  return {
    llmsTxt: shortLines.join('\n').trimEnd() + '\n',
    llmsFullTxt: fullLines.join('\n').trimEnd() + '\n'
  }
}

export function renderModuleAgentCard(
  graph: ArchitectureGraph,
  mod: ArchitectureModuleNode
): string {
  const lines: string[] = [
    `# ${mod.title} (\`${mod.id}\`)`,
    '',
    `- **Package / Module:** \`${mod.name}\` (\`${mod.kind.toUpperCase()}\`)`,
    `- **Domain:** \`${mod.domain}\``,
    `- **Directory:** \`${mod.dir}\` (\`${mod.manifest}\`)`,
    ...(mod.architectureDoc ? [`- **Architecture Guide:** \`${mod.architectureDoc}\``] : []),
    ...(mod.agentsDoc ? [`- **Scoped Agent Rules:** \`${mod.agentsDoc}\``] : []),
    ''
  ]

  if (mod.summary) {
    lines.push('## Summary', '', mod.summary, '')
  }

  lines.push('## Dependency Impact', '')
  lines.push(
    `- **Depends On (${mod.dependsOn.length}):** ${mod.dependsOn.length ? mod.dependsOn.map((d) => `\`${d}\``).join(', ') : 'none'}`
  )
  lines.push(
    `- **Used By (${mod.usedBy.length}):** ${mod.usedBy.length ? mod.usedBy.map((u) => `\`${u}\``).join(', ') : 'none (leaf / entrypoint)'}`
  )
  lines.push('')

  if (mod.rules.length > 0) {
    lines.push('## Applicable Guardrails (Must Follow)', '')
    for (const r of mod.rules) {
      lines.push(`- **${r.id}** (\`${r.source}\`): ${r.summary}`)
    }
    lines.push('')
  }

  if (mod.verifyCommands.length > 0) {
    lines.push('## Minimal Verification Commands', '')
    for (const cmd of mod.verifyCommands) {
      lines.push(`- \`${cmd}\``)
    }
    lines.push('')
  }

  if (mod.subpaths.length > 0) {
    lines.push('## Public Subpaths', '')
    for (const sub of mod.subpaths) {
      lines.push(`- \`${sub.subpath}\` → \`${sub.source ?? sub.target}\``)
    }
    lines.push('')
  }

  if (mod.pluginDetails) {
    const pd = mod.pluginDetails
    lines.push('## Plugin Manifest & Tools', '')
    lines.push(
      `- **Kind:** \`${pd.kind}\` · **Plugin ID:** \`${pd.pluginId}\` (\`v${pd.version}\`)`
    )
    if (pd.placement) {
      lines.push(
        `- **Placement:** ${pd.placement.locations.map((l) => `\`${l}\``).join(', ')}${pd.placement.preferred ? ` (preferred: \`${pd.placement.preferred}\`)` : ''}`
      )
    }
    if (pd.requires.length > 0) {
      lines.push(
        `- **Required Host Capabilities:** ${pd.requires.map((r) => `\`${r}\``).join(', ')}`
      )
    }
    if (pd.activation.length > 0) {
      lines.push(`- **Activation Events:** ${pd.activation.map((a) => `\`${a}\``).join(', ')}`)
    }
    if (pd.skills.length > 0) {
      lines.push(`- **Bundled Skills:** ${pd.skills.map((s) => `\`${s}\``).join(', ')}`)
    }
    for (const tool of pd.tools) {
      const params = tool.properties
        .map((p) => `${p.name}${p.required ? '' : '?'}: ${p.type}`)
        .join(', ')
      lines.push(
        `- **Tool \`${tool.id}\`** (${tool.modelName ? `model: \`${tool.modelName}\`, ` : ''}params: \`{${params}}\`): ${tool.description}`
      )
    }
    for (const sv of pd.sessionViews) {
      lines.push(`- **Session View \`${sv.id}\`**${sv.titleKey ? `: ${sv.titleKey}` : ''}`)
    }
    lines.push('')
  }

  if (mod.apis.length > 0) {
    lines.push(`## Exported Symbols (${mod.apis.length})`, '')
    for (const api of mod.apis) {
      lines.push(
        `- \`${api.signature}\` (${api.file}:${api.line})${api.summary ? ` — ${api.summary}` : ''}`
      )
    }
    lines.push('')
  }

  if (mod.sources.length > 0) {
    lines.push(`## Source Files (${mod.sources.length})`, '')
    for (const src of mod.sources) {
      lines.push(`- \`${src}\``)
    }
    lines.push('')
  }

  const archDoc = mod.architectureDoc
    ? graph.documents.find((d) => d.file === mod.architectureDoc)
    : undefined
  if (archDoc) {
    lines.push(`## Architecture Notes (\`${archDoc.file}\`)`, '', archDoc.body.trim(), '')
  }

  const subArchDocs = mod.documents
    .filter((f) => f !== mod.architectureDoc && f.endsWith('/ARCHITECTURE.md'))
    .map((f) => graph.documents.find((d) => d.file === f))
    .filter((d): d is NonNullable<typeof d> => Boolean(d))
  for (const sd of subArchDocs) {
    lines.push(`## Subpackage Architecture (\`${sd.file}\`)`, '', sd.body.trim(), '')
  }

  return lines.join('\n').trimEnd() + '\n'
}

export function renderChangeContextMarkdown(ctx: ChangeContextResult): string {
  const lines: string[] = [
    '# Pre-Edit Architecture Context',
    '',
    `Target path(s): ${ctx.paths.map((p) => `\`${p}\``).join(', ')} · Revision: \`${ctx.revision}\``,
    ''
  ]

  lines.push('## Owning Modules & Downstream Impact', '')
  if (ctx.modules.length === 0) {
    lines.push('- No owning code module matched (repository-level file).', '')
  } else {
    for (const mod of ctx.modules) {
      lines.push(
        `### \`${mod.id}\` (\`${mod.name}\` in \`${mod.dir}\`)`,
        ...(mod.summary ? [mod.summary] : []),
        `- **Matched Path(s):** ${mod.matchedPaths.map((p) => `\`${p}\``).join(', ')}`,
        `- **Downstream Consumers (${mod.usedBy.length}):** ${mod.usedBy.length ? mod.usedBy.map((u) => `\`${u}\``).join(', ') : 'none'}`,
        `- **Upstream Dependencies (${mod.dependsOn.length}):** ${mod.dependsOn.length ? mod.dependsOn.map((d) => `\`${d}\``).join(', ') : 'none'}`,
        ...(mod.exportedSymbolsInMatchedPaths.length
          ? [
              `- **Public Exports in Target File(s):** ${mod.exportedSymbolsInMatchedPaths.map((s) => `\`${s}\``).join(', ')}`
            ]
          : []),
        ...(mod.architectureDoc
          ? [`- **Read Architecture Guide:** \`${mod.architectureDoc}\``]
          : []),
        ...(mod.agentsDoc ? [`- **Read Scoped Agent Rules:** \`${mod.agentsDoc}\``] : []),
        ...(() => {
          const extraDocs = mod.documents.filter(
            (d) => d !== mod.architectureDoc && d !== mod.agentsDoc
          )
          return extraDocs.length > 0
            ? [
                `- **Related Docs & Ancestor Rules:** ${extraDocs.map((d) => `\`${d}\``).join(', ')}`
              ]
            : []
        })(),
        ''
      )
    }
  }

  lines.push('## Applicable Guardrails (Must Follow)', '')
  if (ctx.applicableRules.length === 0) {
    lines.push('- No specific layer or gate glob restrictions matched.', '')
  } else {
    for (const rule of ctx.applicableRules) {
      lines.push(
        `- **${rule.id}** (\`${rule.source}\` → ${rule.matchedPaths.map((p) => `\`${p}\``).join(', ')}): ${rule.summary}`
      )
    }
    lines.push('')
  }

  lines.push('## Minimal Verification Commands', '')
  if (ctx.verifyCommands.length === 0) {
    lines.push('- `pnpm exec architecture-kit architecture check`', '')
  } else {
    for (const cmd of ctx.verifyCommands) {
      lines.push(`- \`${cmd}\``)
    }
    lines.push('')
  }

  if (ctx.unmappedPaths.length > 0) {
    lines.push('## Unmapped Paths', '', ...ctx.unmappedPaths.map((p) => `- \`${p}\``), '')
  }

  return lines.join('\n').trimEnd() + '\n'
}

export function renderArchitectureCheckMarkdown(check: ArchitectureCheckResult): string {
  const errors = check.findings.filter((f) => f.severity === 'error')
  const warnings = check.findings.filter((f) => f.severity === 'warning')
  const lines: string[] = [
    `# Architecture Documentation Check: ${check.ok ? 'PASS' : 'FAIL'}`,
    '',
    `Checked **${check.checkedFiles}** item(s) · **${errors.length}** error(s) · **${warnings.length}** warning(s)`,
    ''
  ]
  if (check.findings.length === 0) {
    lines.push('All architecture documentation rules passed.')
    return lines.join('\n') + '\n'
  }
  for (const f of check.findings) {
    const loc = f.line !== undefined ? `${f.file}:${f.line}` : f.file
    lines.push(`- **[${f.severity.toUpperCase()}]** \`${loc}\` (\`${f.ruleId}\`) — ${f.message}`)
  }
  return lines.join('\n') + '\n'
}
