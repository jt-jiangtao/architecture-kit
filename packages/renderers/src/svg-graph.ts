import { escapeAttribute, escapeText } from 'entities'
import {
  compareStrings,
  type ArchitectureGraph,
  type ArchitectureModuleNode
} from '@architecture-kit/core-ir'

function truncateLabel(text: string, maxLen: number): string {
  return text.length > maxLen ? `${text.slice(0, maxLen - 1)}…` : text
}

export function renderDomainOverviewSvg(graph: ArchitectureGraph): string {
  if (graph.domains.length === 0) return ''
  const modById = new Map(graph.modules.map((m) => [m.id, m]))

  // Order domains into architectural tiers (Apps/MCP top -> Workbench/Agent/Plugins middle -> Foundation/Core bottom)
  function domainRank(id: string): number {
    if (id === 'apps' || id === 'mcp-servers' || id === 'evals') return 0
    if (id === 'plugins' || id === 'packages/workbench' || id === 'packages/client') return 1
    if (
      id === 'packages/agent' ||
      id === 'packages/office' ||
      id === 'packages/computer-use' ||
      id === 'packages/application'
    ) {
      return 2
    }
    if (id === 'packages/communication' || id === 'packages/plugins' || id === 'packages/ui') {
      return 3
    }
    return 4
  }

  const tiers = new Map<number, typeof graph.domains>()
  for (const dom of graph.domains) {
    const r = domainRank(dom.id)
    const list = tiers.get(r) ?? []
    list.push(dom)
    tiers.set(r, list)
  }
  const sortedTiers = [...tiers.entries()].sort(([a], [b]) => a - b)

  const boxW = 196
  const boxH = 58
  const gapX = 24
  const gapY = 48
  const padX = 24
  const padY = 24

  const maxCols = Math.max(1, ...sortedTiers.map(([, list]) => Math.min(4, list.length)))
  const width = Math.max(680, padX * 2 + maxCols * boxW + (maxCols - 1) * gapX)

  const coords = new Map<string, { x: number; y: number }>()
  let curY = padY
  for (const [, list] of sortedTiers) {
    const sorted = [...list].sort((a, b) => compareStrings(a.id, b.id))
    for (let i = 0; i < sorted.length; i += 4) {
      const row = sorted.slice(i, i + 4)
      const rowWidth = row.length * boxW + (row.length - 1) * gapX
      const startX = Math.round((width - rowWidth) / 2)
      row.forEach((dom, colIdx) => {
        coords.set(dom.id, {
          x: startX + colIdx * (boxW + gapX),
          y: curY
        })
      })
      curY += boxH + gapY
    }
  }
  const height = Math.max(120, curY - gapY + padY)

  // Aggregate cross-domain edge counts
  const domainEdges = new Map<string, { from: string; to: string; count: number }>()
  for (const rel of graph.relations) {
    const fDom = modById.get(rel.from)?.domain
    const tDom = modById.get(rel.to)?.domain
    if (!fDom || !tDom || fDom === tDom) continue
    const key = `${fDom}\0${tDom}`
    const existing = domainEdges.get(key)
    if (existing) existing.count += 1
    else domainEdges.set(key, { from: fDom, to: tDom, count: 1 })
  }

  const edgeSvg: string[] = []
  for (const edge of [...domainEdges.values()].sort(
    (a, b) => compareStrings(a.from, b.from) || compareStrings(a.to, b.to)
  )) {
    const src = coords.get(edge.from)
    const dst = coords.get(edge.to)
    if (!src || !dst) continue
    const x1 = src.x + boxW / 2
    const y1 = src.y <= dst.y ? src.y + boxH : src.y
    const x2 = dst.x + boxW / 2
    const y2 = src.y <= dst.y ? dst.y : dst.y + boxH
    const midY = Math.round((y1 + y2) / 2)
    edgeSvg.push(
      `<path d="M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}" class="ak-svg-edge" marker-end="url(#ak-arrow)" />`
    )
  }

  const nodeSvg: string[] = []
  for (const dom of graph.domains) {
    const pos = coords.get(dom.id)
    if (!pos) continue
    const anchor = `#domain-${escapeAttribute(dom.c4Id)}`
    nodeSvg.push(
      `<a href="${anchor}" class="ak-svg-link">` +
        `<rect x="${pos.x}" y="${pos.y}" width="${boxW}" height="${boxH}" rx="8" class="ak-svg-node" />` +
        `<text x="${pos.x + 14}" y="${pos.y + 25}" class="ak-svg-title">${escapeText(truncateLabel(dom.title, 22))}</text>` +
        `<text x="${pos.x + 14}" y="${pos.y + 44}" class="ak-svg-sub">${escapeText(`${dom.id} · ${dom.moduleIds.length} module(s)`)}</text>` +
        `</a>`
    )
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" class="ak-diagram" role="img" aria-label="Domain architecture map">`,
    `<defs><marker id="ak-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" class="ak-svg-arrow" /></marker></defs>`,
    ...edgeSvg,
    ...nodeSvg,
    `</svg>`
  ].join('')
}

export function renderModuleNeighborhoodSvg(graph: ArchitectureGraph, moduleId: string): string {
  const byId = new Map<string, ArchitectureModuleNode>(graph.modules.map((m) => [m.id, m]))
  const center = byId.get(moduleId)
  if (!center) return ''
  if (center.usedBy.length === 0 && center.dependsOn.length === 0) return ''

  const maxSide = 14
  const upstreamIds = center.usedBy.slice(0, maxSide)
  const downstreamIds = center.dependsOn.slice(0, maxSide)
  const extraUp = center.usedBy.length - upstreamIds.length
  const extraDown = center.dependsOn.length - downstreamIds.length

  const boxW = 210
  const boxH = 44
  const gapY = 12
  const padX = 24
  const padY = 34
  const colGap = 86

  const leftRows = upstreamIds.length + (extraUp > 0 ? 1 : 0)
  const rightRows = downstreamIds.length + (extraDown > 0 ? 1 : 0)
  const maxRows = Math.max(1, leftRows, rightRows)

  const width = padX * 2 + boxW * 3 + colGap * 2
  const contentH = maxRows * boxH + (maxRows - 1) * gapY
  const height = Math.max(130, padY + contentH + 24)

  const leftX = padX
  const centerX = padX + boxW + colGap
  const rightX = padX + (boxW + colGap) * 2
  const centerY = Math.round(padY + (contentH - boxH) / 2)

  function columnStartY(rows: number): number {
    if (rows <= 0) return padY
    const colH = rows * boxH + (rows - 1) * gapY
    return Math.round(padY + (contentH - colH) / 2)
  }

  const leftStartY = columnStartY(leftRows)
  const rightStartY = columnStartY(rightRows)

  const edges: string[] = []
  const nodes: string[] = [
    `<text x="${leftX}" y="20" class="ak-svg-col-label">Used By (${center.usedBy.length})</text>`,
    `<text x="${centerX}" y="20" class="ak-svg-col-label">Current Module</text>`,
    `<text x="${rightX}" y="20" class="ak-svg-col-label">Depends On (${center.dependsOn.length})</text>`
  ]

  upstreamIds.forEach((id, idx) => {
    const peer = byId.get(id)
    const y = leftStartY + idx * (boxH + gapY)
    const x1 = leftX + boxW
    const y1 = y + boxH / 2
    const x2 = centerX
    const y2 = centerY + boxH / 2
    const midX = Math.round((x1 + x2) / 2)
    edges.push(
      `<path d="M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}" class="ak-svg-edge" marker-end="url(#ak-mod-arrow)" />`
    )
    nodes.push(
      `<a href="../${encodeURIComponent(id)}/index.html" class="ak-svg-link">` +
        `<rect x="${leftX}" y="${y}" width="${boxW}" height="${boxH}" rx="6" class="ak-svg-node" />` +
        `<text x="${leftX + 12}" y="${y + 19}" class="ak-svg-title">${escapeText(truncateLabel(peer?.id ?? id, 24))}</text>` +
        `<text x="${leftX + 12}" y="${y + 35}" class="ak-svg-sub">${escapeText(truncateLabel(peer?.domain ?? '', 26))}</text>` +
        `</a>`
    )
  })
  if (extraUp > 0) {
    const y = leftStartY + upstreamIds.length * (boxH + gapY)
    nodes.push(
      `<rect x="${leftX}" y="${y}" width="${boxW}" height="${boxH}" rx="6" class="ak-svg-node-muted" />` +
        `<text x="${leftX + 12}" y="${y + 26}" class="ak-svg-sub">+${extraUp} more consumer(s) below</text>`
    )
  }

  nodes.push(
    `<rect x="${centerX}" y="${centerY}" width="${boxW}" height="${boxH}" rx="7" class="ak-svg-node-active" />` +
      `<text x="${centerX + 12}" y="${centerY + 19}" class="ak-svg-title-active">${escapeText(truncateLabel(center.id, 24))}</text>` +
      `<text x="${centerX + 12}" y="${centerY + 35}" class="ak-svg-sub">${escapeText(truncateLabel(center.name, 26))}</text>`
  )

  downstreamIds.forEach((id, idx) => {
    const peer = byId.get(id)
    const y = rightStartY + idx * (boxH + gapY)
    const x1 = centerX + boxW
    const y1 = centerY + boxH / 2
    const x2 = rightX
    const y2 = y + boxH / 2
    const midX = Math.round((x1 + x2) / 2)
    edges.push(
      `<path d="M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}" class="ak-svg-edge" marker-end="url(#ak-mod-arrow)" />`
    )
    nodes.push(
      `<a href="../${encodeURIComponent(id)}/index.html" class="ak-svg-link">` +
        `<rect x="${rightX}" y="${y}" width="${boxW}" height="${boxH}" rx="6" class="ak-svg-node" />` +
        `<text x="${rightX + 12}" y="${y + 19}" class="ak-svg-title">${escapeText(truncateLabel(peer?.id ?? id, 24))}</text>` +
        `<text x="${rightX + 12}" y="${y + 35}" class="ak-svg-sub">${escapeText(truncateLabel(peer?.domain ?? '', 26))}</text>` +
        `</a>`
    )
  })
  if (extraDown > 0) {
    const y = rightStartY + downstreamIds.length * (boxH + gapY)
    nodes.push(
      `<rect x="${rightX}" y="${y}" width="${boxW}" height="${boxH}" rx="6" class="ak-svg-node-muted" />` +
        `<text x="${rightX + 12}" y="${y + 26}" class="ak-svg-sub">+${extraDown} more dependency(s) below</text>`
    )
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" class="ak-diagram" role="img" aria-label="1-hop dependency neighborhood for ${escapeAttribute(center.id)}">`,
    `<defs><marker id="ak-mod-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" class="ak-svg-arrow" /></marker></defs>`,
    ...edges,
    ...nodes,
    `</svg>`
  ].join('')
}
