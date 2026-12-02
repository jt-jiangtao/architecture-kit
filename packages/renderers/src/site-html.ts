import { escapeAttribute, escapeText } from 'entities'
import MarkdownIt from 'markdown-it'
import { mkdir, realpath, writeFile } from 'node:fs/promises'
import { dirname, join, posix } from 'node:path'
import {
  compareStrings,
  type ArchitectureDoc,
  type ArchitectureGraph,
  type ArchitectureModuleNode,
  type TypePage
} from '@architecture-kit/core-ir'
import type { ArchitectureRendererPort, ModuleArtifacts } from '@architecture-kit/ports'
import { renderLlmsTxt, renderModuleAgentCard } from './agent-artifacts.js'
import { renderDomainOverviewSvg, renderModuleNeighborhoodSvg } from './svg-graph.js'

const PORTAL_CSS = `:root {
  --bg: #ffffff;
  --surface: #f8fafc;
  --surface-hover: #f1f5f9;
  --border: #e2e8f0;
  --ink: #0f172a;
  --muted: #475569;
  --accent: #2563eb;
  --accent-soft: #eff6ff;
  --code-bg: #f1f5f9;
  --warn-bg: #fffbeb;
  --warn-border: #fcd34d;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #0b1120;
    --surface: #111827;
    --surface-hover: #1e293b;
    --border: #1f2937;
    --ink: #f1f5f9;
    --muted: #94a3b8;
    --accent: #60a5fa;
    --accent-soft: #172554;
    --code-bg: #1e293b;
    --warn-bg: #292524;
    --warn-border: #78350f;
  }
}
* { box-sizing: border-box; }
body {
  margin: 0;
  font: 15px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif;
  background: var(--bg);
  color: var(--ink);
}
a { color: var(--accent); text-decoration: none; }
a:hover { text-decoration: underline; }
code, pre { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 0.9em; }
code { background: var(--code-bg); padding: 0.15em 0.38em; border-radius: 4px; }
pre { background: var(--code-bg); padding: 14px 16px; border-radius: 8px; overflow-x: auto; border: 1px solid var(--border); }
pre code { background: none; padding: 0; }
.ak-shell { display: grid; grid-template-columns: 272px minmax(0, 1fr); min-height: 100vh; }
.ak-sidebar {
  border-right: 1px solid var(--border);
  background: var(--surface);
  padding: 20px 16px;
  position: sticky;
  top: 0;
  height: 100vh;
  overflow-y: auto;
}
.ak-brand { font-weight: 700; font-size: 16px; display: block; color: var(--ink); margin-bottom: 12px; }
.ak-search-btn {
  width: 100%;
  text-align: left;
  padding: 8px 10px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--muted);
  cursor: pointer;
  margin-bottom: 16px;
  font-size: 13px;
}
.ak-nav-group { margin-bottom: 14px; }
.ak-nav-title { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); margin: 8px 0 4px; }
.ak-nav-list { list-style: none; padding: 0; margin: 0; }
.ak-nav-list li a {
  display: block;
  padding: 4px 8px;
  border-radius: 5px;
  color: var(--ink);
  font-size: 13.5px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ak-nav-list li a:hover, .ak-nav-list li a[aria-current="page"] {
  background: var(--accent-soft);
  color: var(--accent);
  text-decoration: none;
}
.ak-main { padding: 32px 44px 64px; max-width: 1120px; width: 100%; }
.ak-meta-bar { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 20px; color: var(--muted); font-size: 13px; }
.ak-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 12px;
  background: var(--surface);
  border: 1px solid var(--border);
  color: var(--muted);
}
.ak-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 14px; margin: 14px 0 28px; }
.ak-card {
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 14px 16px;
  background: var(--surface);
}
.ak-card h3 { margin: 0 0 6px; font-size: 15px; }
.ak-card p { margin: 0 0 10px; color: var(--muted); font-size: 13.5px; }
.ak-rule-box {
  border-left: 3px solid var(--accent);
  background: var(--surface);
  padding: 10px 14px;
  border-radius: 0 6px 6px 0;
  margin-bottom: 10px;
}
.ak-table-wrap { overflow-x: auto; margin: 14px 0 24px; }
table { width: 100%; border-collapse: collapse; font-size: 13.5px; }
th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--border); vertical-align: top; }
th { color: var(--muted); font-weight: 600; background: var(--surface); }
.ak-diagram { width: 100%; height: auto; border: 1px solid var(--border); border-radius: 8px; background: var(--surface); margin: 12px 0 24px; }
.ak-svg-node { fill: var(--bg); stroke: var(--border); stroke-width: 1.2; }
.ak-svg-link:hover .ak-svg-node { stroke: var(--accent); }
.ak-svg-node-active { fill: var(--accent-soft); stroke: var(--accent); stroke-width: 1.8; }
.ak-svg-node-muted { fill: var(--surface); stroke: var(--border); stroke-dasharray: 4 3; }
.ak-svg-title { fill: var(--ink); font-size: 12.5px; font-weight: 600; }
.ak-svg-title-active { fill: var(--accent); font-size: 12.5px; font-weight: 700; }
.ak-svg-sub { fill: var(--muted); font-size: 11px; }
.ak-svg-col-label { fill: var(--muted); font-size: 11px; font-weight: 700; text-transform: uppercase; }
.ak-svg-edge { fill: none; stroke: var(--muted); stroke-width: 1.2; opacity: 0.65; }
.ak-svg-arrow { fill: var(--muted); }
.ak-modal {
  position: fixed; inset: 0; background: rgba(15, 23, 42, 0.55);
  display: none; align-items: flex-start; justify-content: center; padding-top: 10vh; z-index: 50;
}
.ak-modal.open { display: flex; }
.ak-modal-panel {
  width: min(640px, 92vw); background: var(--bg); border: 1px solid var(--border);
  border-radius: 10px; padding: 14px; box-shadow: 0 20px 40px rgba(0,0,0,0.25);
}
.ak-modal-input {
  width: 100%; padding: 10px 12px; font-size: 15px; border: 1px solid var(--border);
  border-radius: 6px; background: var(--surface); color: var(--ink); margin-bottom: 10px;
}
.ak-modal-results { list-style: none; padding: 0; margin: 0; max-height: 55vh; overflow-y: auto; }
.ak-modal-results li a { display: block; padding: 8px 10px; border-radius: 6px; color: var(--ink); }
.ak-modal-results li a:hover { background: var(--accent-soft); text-decoration: none; }
#build-status:not(:empty) { background: var(--warn-bg); border-bottom: 1px solid var(--warn-border); padding: 8px 16px; font-size: 13px; }
@media (max-width: 860px) {
  .ak-shell { grid-template-columns: 1fr; }
  .ak-sidebar { position: static; height: auto; border-right: 0; border-bottom: 1px solid var(--border); }
  .ak-main { padding: 20px 18px 48px; }
}
`

const PORTAL_SEARCH_JS = `(() => {
  const btn = document.getElementById('ak-open-search');
  const modal = document.getElementById('ak-search-modal');
  const input = document.getElementById('ak-search-input');
  const list = document.getElementById('ak-search-results');
  if (!btn || !modal || !input || !list) return;
  const rootPrefix = document.documentElement.dataset.root || '.';
  let indexPromise = null;
  function loadIndex() {
    if (!indexPromise) {
      indexPromise = fetch(rootPrefix + '/search-index.json').then(r => r.json()).catch(() => []);
    }
    return indexPromise;
  }
  function openModal() {
    modal.classList.add('open');
    input.focus();
    renderResults(input.value);
  }
  function closeModal() { modal.classList.remove('open'); }
  async function renderResults(q) {
    const items = await loadIndex();
    const needle = q.trim().toLowerCase();
    const filtered = !needle
      ? items.slice(0, 20)
      : items.filter(it => (it.title + ' ' + it.id + ' ' + it.summary).toLowerCase().includes(needle)).slice(0, 30);
    list.textContent = '';
    for (const item of filtered) {
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.href = rootPrefix + item.href;
      const strong = document.createElement('strong');
      strong.textContent = '[' + item.kind + '] ' + item.title;
      const br = document.createElement('br');
      const small = document.createElement('small');
      small.textContent = item.summary;
      a.append(strong, br, small);
      li.appendChild(a);
      list.appendChild(li);
    }
  }
  btn.addEventListener('click', openModal);
  modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
  input.addEventListener('input', () => renderResults(input.value));
  window.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openModal(); }
    else if (e.key === '/' && document.activeElement !== input && !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName || '')) { e.preventDefault(); openModal(); }
    else if (e.key === 'Escape' && modal.classList.contains('open')) { closeModal(); }
  });
})();
`

function relativePrefixForRoute(routePath: string): string {
  // routePath starts with '/', e.g. '/index.html' -> '.', '/modules/foo/index.html' -> '../..'
  const clean = routePath.replace(/^\/+/, '')
  const depth = clean.split('/').length - 1
  return depth <= 0 ? '.' : Array.from({ length: depth }, () => '..').join('/')
}

function renderMarkdownBody(
  doc: ArchitectureDoc,
  rootPrefix: string,
  docsByFile: Map<string, ArchitectureDoc>,
  graph: ArchitectureGraph,
  previewSourcePaths?: ReadonlySet<string> | undefined
): string {
  const md = new MarkdownIt({ html: false, linkify: true })
  md.renderer.rules.table_open = () => '<div class="ak-table-wrap"><table>\n'
  md.renderer.rules.table_close = () => '</table></div>\n'

  md.renderer.rules.link_open = (tokens, i, opts, _env, self) => {
    const rawHref = tokens[i]!.attrGet('href')
    if (rawHref && !/^([a-z][a-z\d+.-]*:|#|\/\/)/i.test(rawHref)) {
      const [filePart, anchor] = rawHref.split('#')
      const cleanPart = (filePart ?? '').split('?')[0]!
      let resolvedRel = cleanPart
      try {
        const decoded = decodeURIComponent(cleanPart)
        resolvedRel = decoded.startsWith('/')
          ? posix.normalize(decoded.slice(1))
          : posix.normalize(posix.join(posix.dirname(doc.file), decoded))
      } catch {
        // Keep raw
      }
      if (
        resolvedRel &&
        resolvedRel !== '.' &&
        resolvedRel !== '..' &&
        !resolvedRel.startsWith('../')
      ) {
        const targetDoc = docsByFile.get(resolvedRel)
        if (targetDoc) {
          tokens[i]!.attrSet(
            'href',
            `${rootPrefix}${targetDoc.route}.html${anchor ? '#' + anchor : ''}`
          )
        } else if (
          graph.mode === 'preview' &&
          (!previewSourcePaths || previewSourcePaths.has(resolvedRel))
        ) {
          tokens[i]!.attrSet(
            'href',
            `${rootPrefix}/sources/${resolvedRel.split('/').map(encodeURIComponent).join('/')}.html${anchor ? '#' + anchor : ''}`
          )
        } else if (graph.repository && !graph.dirty && graph.revision !== 'uncommitted') {
          const blobSeg = graph.repository.includes('gitlab') ? '/-/blob/' : '/blob/'
          tokens[i]!.attrSet(
            'href',
            `${graph.repository}${blobSeg}${graph.revision}/${resolvedRel.split('/').map(encodeURIComponent).join('/')}${anchor ? '#' + anchor : ''}`
          )
        }
      }
    }
    return self.renderToken(tokens, i, opts)
  }

  // Strip frontmatter before rendering
  const stripped = doc.body.replace(/^---\n[\s\S]*?\n---\n?/, '')
  return md.render(stripped)
}

function renderShell({
  title,
  routePath,
  sidebarHtml,
  bodyHtml
}: {
  title: string
  routePath: string
  sidebarHtml: string
  bodyHtml: string
}): string {
  const rootPrefix = relativePrefixForRoute(routePath)
  return `<!doctype html>
<html lang="zh-CN" data-root="${escapeAttribute(rootPrefix)}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeText(title)} · Architecture Kit</title>
  <link rel="stylesheet" href="${escapeAttribute(rootPrefix)}/assets/style.css" />
</head>
<body>
  <div id="build-status" role="status"></div>
  <div class="ak-shell">
    <aside class="ak-sidebar">
      <a class="ak-brand" href="${escapeAttribute(rootPrefix)}/index.html">Architecture Kit</a>
      <button type="button" id="ak-open-search" class="ak-search-btn">Search modules, APIs, rules… ( / )</button>
      ${sidebarHtml}
    </aside>
    <main class="ak-main">
      ${bodyHtml}
    </main>
  </div>
  <div id="ak-search-modal" class="ak-modal" role="dialog" aria-modal="true" aria-label="Search architecture">
    <div class="ak-modal-panel">
      <input id="ak-search-input" class="ak-modal-input" type="search" placeholder="Type module, symbol, type, ADR, or rule..." autocomplete="off" />
      <ul id="ak-search-results" class="ak-modal-results"></ul>
    </div>
  </div>
  <script src="${escapeAttribute(rootPrefix)}/assets/search.js"></script>
</body>
</html>
`
}

function buildSidebar(graph: ArchitectureGraph, routePath: string, currentHref?: string): string {
  const rootPrefix = relativePrefixForRoute(routePath)
  const modById = new Map(graph.modules.map((m) => [m.id, m]))
  const parts: string[] = [
    `<div class="ak-nav-group"><ul class="ak-nav-list">` +
      `<li><a href="${escapeAttribute(rootPrefix)}/index.html"${currentHref === '/index.html' ? ' aria-current="page"' : ''}>Overview &amp; Domain Map</a></li>` +
      `<li><a href="${escapeAttribute(rootPrefix)}/llms.txt">Agent Index (llms.txt)</a></li>` +
      `</ul></div>`
  ]

  for (const dom of graph.domains) {
    const mods = dom.moduleIds
      .map((id) => modById.get(id))
      .filter((m): m is ArchitectureModuleNode => Boolean(m))
    if (mods.length === 0) continue
    parts.push(
      `<div class="ak-nav-group">` +
        `<div class="ak-nav-title">${escapeText(dom.title)}</div>` +
        `<ul class="ak-nav-list">` +
        mods
          .map((m) => {
            const target = `/modules/${encodeURIComponent(m.id)}/index.html`
            const active = currentHref === target ? ' aria-current="page"' : ''
            return `<li><a href="${escapeAttribute(rootPrefix + target)}"${active}>${escapeText(m.id)}</a></li>`
          })
          .join('') +
        `</ul></div>`
    )
  }

  if (graph.decisions.length > 0) {
    parts.push(
      `<div class="ak-nav-group"><div class="ak-nav-title">Decisions (ADR)</div><ul class="ak-nav-list">` +
        graph.decisions
          .map((d) => {
            const target = `${d.route}.html`
            const active = currentHref === target ? ' aria-current="page"' : ''
            return `<li><a href="${escapeAttribute(rootPrefix + target)}"${active}>${escapeText(d.id)}</a></li>`
          })
          .join('') +
        `</ul></div>`
    )
  }

  return parts.join('\n')
}

function renderTypePageBody(
  tp: TypePage,
  typesById: Map<string, TypePage>,
  rootPrefix: string,
  sourceHref: string
): string {
  const rows = tp.fields.map((f) => {
    let pos = 0
    let sigHtml = ''
    for (const link of f.links) {
      const targetType = typesById.get(link.id)
      sigHtml += escapeText(f.text.slice(pos, link.start))
      if (targetType) {
        sigHtml += `<a href="${escapeAttribute(rootPrefix + targetType.route + '.html')}">${escapeText(f.text.slice(link.start, link.end))}</a>`
      } else {
        sigHtml += escapeText(f.text.slice(link.start, link.end))
      }
      pos = link.end
    }
    sigHtml += escapeText(f.text.slice(pos))
    return (
      `<tr id="field-${escapeAttribute(f.path)}">` +
      `<td><code>${escapeText(f.path)}</code></td>` +
      `<td><pre><code>${sigHtml}</code></pre></td>` +
      `<td>${f.optional ? 'Optional' : 'Required'}</td>` +
      `</tr>`
    )
  })

  const backLinks = tp.referencedBy.map(
    (r) =>
      `<li><a href="${escapeAttribute(rootPrefix + r.href)}">${escapeText(`${r.name} · ${r.path}`)}</a></li>`
  )

  return [
    `<div class="ak-meta-bar">` +
      `<span class="ak-badge">${escapeText(tp.kind)}</span>` +
      `<a class="ak-badge" href="${escapeAttribute(`${rootPrefix}/modules/${encodeURIComponent(tp.moduleId)}/index.html`)}">Module: ${escapeText(tp.moduleId)}</a>` +
      `<a class="ak-badge" href="${escapeAttribute(sourceHref)}">${escapeText(`${tp.file}:${tp.line}`)}</a>` +
      `</div>`,
    `<h1>${escapeText(tp.name)}</h1>`,
    tp.summary ? `<p>${escapeText(tp.summary)}</p>` : '',
    rows.length > 0
      ? `<div class="ak-table-wrap"><table><thead><tr><th>Field / Parameter</th><th>Type / Value</th><th>Optionality</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`
      : `<p>No structured member fields.</p>`,
    backLinks.length > 0 ? `<h2>Referenced By</h2><ul>${backLinks.join('')}</ul>` : ''
  ]
    .filter(Boolean)
    .join('\n')
}

async function writeHtmlFile(siteDir: string, routePath: string, html: string): Promise<void> {
  const file = join(siteDir, routePath.replace(/^\/+/, ''))
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, html, 'utf8')
}

export async function publishArchitectureSite({
  graph,
  output,
  preview = false,
  previewSources,
  signal
}: {
  root: string
  graph: ArchitectureGraph
  output: string
  preview?: boolean | undefined
  previewSources?: Map<string, string> | undefined
  signal: AbortSignal
}): Promise<ModuleArtifacts> {
  signal.throwIfAborted()
  if ((await realpath(output)) !== output) {
    throw Error('Architecture output directory changed')
  }

  const siteDir = join(output, 'site')
  await mkdir(join(siteDir, 'assets'), { recursive: true })
  await mkdir(join(siteDir, 'agent', 'modules'), { recursive: true })

  await writeFile(join(siteDir, 'assets', 'style.css'), PORTAL_CSS, 'utf8')
  await writeFile(join(siteDir, 'assets', 'search.js'), PORTAL_SEARCH_JS, 'utf8')

  const modById = new Map(graph.modules.map((m) => [m.id, m]))
  const docsByFile = new Map(graph.documents.map((d) => [d.file, d]))
  const typesById = new Map(graph.types.map((t) => [t.id, t]))

  const resolveSourceHref = (
    rootPrefix: string,
    file: string,
    line: number,
    rawSourceUrl?: string
  ) => {
    if (preview) {
      return `${rootPrefix}/sources/${file.split('/').map(encodeURIComponent).join('/')}.html#L${line}`
    }
    if (rawSourceUrl && /^https?:\/\//.test(rawSourceUrl)) return rawSourceUrl
    if (graph.repository && !graph.dirty && graph.revision !== 'uncommitted') {
      const blobSeg = graph.repository.includes('gitlab') ? '/-/blob/' : '/blob/'
      return `${graph.repository}${blobSeg}${graph.revision}/${file.split('/').map(encodeURIComponent).join('/')}#L${line}`
    }
    return `${file}#L${line}`
  }

  // 1. Render Overview Home Page (/index.html)
  const homeRoute = '/index.html'
  const domainSections = graph.domains
    .map((dom) => {
      const mods = dom.moduleIds
        .map((id) => modById.get(id))
        .filter((m): m is ArchitectureModuleNode => Boolean(m))
      if (mods.length === 0) return ''
      const cards = mods
        .map(
          (m) =>
            `<article class="ak-card">` +
            `<h3><a href="./modules/${encodeURIComponent(m.id)}/index.html">${escapeText(m.title)}</a></h3>` +
            `<p>${escapeText(m.summary || m.name)}</p>` +
            `<div class="ak-meta-bar">` +
            `<span class="ak-badge">${escapeText(m.kind.toUpperCase())}</span>` +
            `<span class="ak-badge">${m.apis.length} APIs</span>` +
            `<span class="ak-badge">${m.usedBy.length} Consumers</span>` +
            (m.rules.length > 0 ? `<span class="ak-badge">${m.rules.length} Rules</span>` : '') +
            `</div>` +
            `</article>`
        )
        .join('')
      return `<section id="domain-${escapeAttribute(dom.c4Id)}"><h2>${escapeText(dom.title)} <small>(${escapeText(dom.id)})</small></h2><div class="ak-grid">${cards}</div></section>`
    })
    .filter(Boolean)
    .join('\n')

  const systemDocs = graph.documents.filter((d) => d.kind === 'system')
  const systemSection =
    systemDocs.length > 0
      ? `<section><h2>System Architecture Guides</h2><ul>` +
        systemDocs
          .map(
            (d) =>
              `<li><a href=".${escapeAttribute(d.route)}.html">${escapeText(d.title)}</a> — ${escapeText(d.summary || d.file)}</li>`
          )
          .join('') +
        `</ul></section>`
      : ''

  const overviewSvg = renderDomainOverviewSvg(graph)
  const homeBody = [
    `<div class="ak-meta-bar">` +
      `<span class="ak-badge">${escapeText(graph.mode)} · ${escapeText(graph.revision.slice(0, 12))}${graph.dirty ? ' (dirty)' : ''}</span>` +
      `<span class="ak-badge">${graph.modules.length} Modules</span>` +
      `<span class="ak-badge">${graph.types.length} Types</span>` +
      `<span class="ak-badge">${graph.relations.length} Dependency Edges</span>` +
      `<a class="ak-badge" href="./llms.txt">llms.txt</a>` +
      `<a class="ak-badge" href="./agent/index.json">agent/index.json</a>` +
      `</div>`,
    `<h1>Architecture Overview</h1>`,
    overviewSvg,
    systemSection,
    domainSections || `<p>No workspace modules discovered.</p>`
  ].join('\n')

  await writeHtmlFile(
    siteDir,
    homeRoute,
    renderShell({
      title: 'Architecture Overview',
      routePath: homeRoute,
      sidebarHtml: buildSidebar(graph, homeRoute, homeRoute),
      bodyHtml: homeBody
    })
  )

  // 2. Render Module Pages (/modules/<id>/index.html) & Agent Cards (/agent/modules/<id>.md)
  for (const mod of graph.modules) {
    signal.throwIfAborted()
    const route = `/modules/${encodeURIComponent(mod.id)}/index.html`
    const rootPrefix = relativePrefixForRoute(route)
    const neighborhoodSvg = renderModuleNeighborhoodSvg(graph, mod.id)

    const archDoc = mod.architectureDoc ? docsByFile.get(mod.architectureDoc) : undefined
    const subDocs = mod.documents
      .filter((f) => f !== mod.architectureDoc)
      .map((f) => docsByFile.get(f))
      .filter((d): d is ArchitectureDoc => Boolean(d))

    const rulesHtml =
      mod.rules.length > 0
        ? `<section><h2>Applicable Guardrails (${mod.rules.length})</h2>` +
          mod.rules
            .map(
              (r) =>
                `<div class="ak-rule-box"><strong>${escapeText(r.id)}</strong> <code>${escapeText(r.source)}</code><br/>${escapeText(r.summary)}</div>`
            )
            .join('') +
          (mod.verifyCommands.length > 0
            ? `<p><strong>Minimal Verify:</strong> ${mod.verifyCommands.map((c) => `<code>${escapeText(c)}</code>`).join(' · ')}</p>`
            : '') +
          `</section>`
        : ''

    const peerLinks = (ids: string[]) =>
      ids.length === 0
        ? 'none'
        : ids
            .map(
              (id) =>
                `<a href="../${encodeURIComponent(id)}/index.html"><code>${escapeText(id)}</code></a>`
            )
            .join(', ')

    const apisHtml =
      mod.apis.length > 0
        ? `<section><h2>Public APIs (${mod.apis.length})</h2><div class="ak-table-wrap"><table><thead><tr><th>Symbol</th><th>Signature &amp; Summary</th><th>Source</th></tr></thead><tbody>` +
          mod.apis
            .map((api) => {
              const matchingType = graph.types.find(
                (t) => t.moduleId === mod.id && t.name === api.name && t.file === api.file
              )
              const nameCell = matchingType
                ? `<a href="${escapeAttribute(rootPrefix + matchingType.route + '.html')}"><code>${escapeText(api.name)}</code></a>`
                : `<code>${escapeText(api.name)}</code>`
              const srcHref = resolveSourceHref(rootPrefix, api.file, api.line, api.sourceUrl)
              return (
                `<tr id="api-${escapeAttribute(api.name)}">` +
                `<td>${nameCell}</td>` +
                `<td><code>${escapeText(api.signature)}</code>${api.summary ? `<br/><small>${escapeText(api.summary)}</small>` : ''}</td>` +
                `<td><a href="${escapeAttribute(srcHref)}">${escapeText(`${api.file}:${api.line}`)}</a></td>` +
                `</tr>`
              )
            })
            .join('') +
          `</tbody></table></div></section>`
        : ''

    const modTypes = graph.types.filter((t) => t.moduleId === mod.id)
    const typesHtml =
      modTypes.length > 0
        ? `<section><h2>Types &amp; Protocols (${modTypes.length})</h2><ul>` +
          modTypes
            .map(
              (t) =>
                `<li><a href="${escapeAttribute(rootPrefix + t.route + '.html')}"><code>${escapeText(t.name)}</code></a> (${escapeText(t.kind)}) — ${escapeText(t.summary || `${t.fields.length} field(s)`)}</li>`
            )
            .join('') +
          `</ul></section>`
        : ''

    const subDocsHtml =
      subDocs.length > 0
        ? `<section><h2>Scoped Guides &amp; Agent Rules</h2><ul>` +
          subDocs
            .map(
              (d) =>
                `<li><a href="${escapeAttribute(rootPrefix + d.route + '.html')}">${escapeText(d.title)}</a> (<code>${escapeText(d.file)}</code>)</li>`
            )
            .join('') +
          `</ul></section>`
        : ''

    const moduleBody = [
      `<div class="ak-meta-bar">` +
        `<span class="ak-badge">${escapeText(mod.domain)}</span>` +
        `<span class="ak-badge">${escapeText(mod.kind.toUpperCase())}</span>` +
        `<span class="ak-badge"><code>${escapeText(mod.dir)}</code></span>` +
        `<a class="ak-badge" href="${escapeAttribute(`${rootPrefix}/agent/modules/${encodeURIComponent(mod.id)}.md`)}">Agent Briefing (.md)</a>` +
        `</div>`,
      `<h1>${escapeText(mod.title)}</h1>`,
      `<p><code>${escapeText(mod.name)}</code>${mod.summary ? ` — ${escapeText(mod.summary)}` : ''}</p>`,
      `<p><strong>Used By (${mod.usedBy.length}):</strong> ${peerLinks(mod.usedBy)}<br/><strong>Depends On (${mod.dependsOn.length}):</strong> ${peerLinks(mod.dependsOn)}</p>`,
      neighborhoodSvg,
      rulesHtml,
      archDoc
        ? `<section class="ak-prose">${renderMarkdownBody(archDoc, rootPrefix, docsByFile, graph, previewSources ? new Set(previewSources.keys()) : undefined)}</section>`
        : '',
      subDocsHtml,
      apisHtml,
      typesHtml
    ]
      .filter(Boolean)
      .join('\n')

    await writeHtmlFile(
      siteDir,
      route,
      renderShell({
        title: mod.title,
        routePath: route,
        sidebarHtml: buildSidebar(graph, route, route),
        bodyHtml: moduleBody
      })
    )

    await writeFile(
      join(siteDir, 'agent', 'modules', `${mod.id}.md`),
      renderModuleAgentCard(graph, mod),
      'utf8'
    )
  }

  // 3. Render Type Pages
  for (const tp of graph.types) {
    const route = `${tp.route}.html`
    const rootPrefix = relativePrefixForRoute(route)
    const srcHref = resolveSourceHref(rootPrefix, tp.file, tp.line)
    await writeHtmlFile(
      siteDir,
      route,
      renderShell({
        title: tp.name,
        routePath: route,
        sidebarHtml: buildSidebar(graph, route),
        bodyHtml: renderTypePageBody(tp, typesById, rootPrefix, srcHref)
      })
    )
  }

  // 4. Render Standalone Documents & ADRs
  for (const doc of graph.documents) {
    const route = `${doc.route}.html`
    const rootPrefix = relativePrefixForRoute(route)
    const docBody = [
      `<div class="ak-meta-bar">` +
        `<span class="ak-badge">${escapeText(doc.kind)}</span>` +
        `<span class="ak-badge"><code>${escapeText(doc.file)}</code> (${doc.lineCount} lines)</span>` +
        (doc.moduleId
          ? `<a class="ak-badge" href="${escapeAttribute(`${rootPrefix}/modules/${encodeURIComponent(doc.moduleId)}/index.html`)}">Module: ${escapeText(doc.moduleId)}</a>`
          : '') +
        `</div>`,
      `<article class="ak-prose">${renderMarkdownBody(doc, rootPrefix, docsByFile, graph, previewSources ? new Set(previewSources.keys()) : undefined)}</article>`
    ].join('\n')

    await writeHtmlFile(
      siteDir,
      route,
      renderShell({
        title: doc.title,
        routePath: route,
        sidebarHtml: buildSidebar(graph, route, route),
        bodyHtml: docBody
      })
    )
  }

  // 5. Preview Source Snapshots
  if (preview && previewSources) {
    for (const [fileRel, text] of previewSources.entries()) {
      const escaped = escapeText(text)
      const lines = escaped
        .split('\n')
        .map((line, i) => `<span id="L${i + 1}">${String(i + 1).padStart(4, ' ')}  ${line}</span>`)
      const snapHtml =
        `<!doctype html><meta charset="utf-8"><title>${escapeText(fileRel)}</title>` +
        `<style>body{font-family:ui-monospace,monospace;margin:16px}:target{background:#fde68a;color:#0f172a}</style>` +
        `<pre>${lines.join('\n')}</pre>`
      const snapFile = join(siteDir, 'sources', `${fileRel}.html`)
      await mkdir(dirname(snapFile), { recursive: true })
      await writeFile(snapFile, snapHtml, 'utf8')
    }
  }

  // 6. Write Machine & Agent JSON / Text Indexes
  const json = (value: unknown) => JSON.stringify(value, null, 2) + '\n'

  const sourceIndex = graph.modules
    .flatMap((m) =>
      m.apis.map((api) => ({
        file: api.file,
        line: api.line,
        symbol: api.name,
        kind: api.kind,
        moduleId: m.id,
        package: m.name,
        href: `site/modules/${encodeURIComponent(m.id)}/index.html#api-${encodeURIComponent(api.name)}`
      }))
    )
    .sort(
      (a, b) =>
        compareStrings(a.file, b.file) || a.line - b.line || compareStrings(a.symbol, b.symbol)
    )

  const seenSearchRules = new Map<
    string,
    { rule: (typeof graph.modules)[number]['rules'][number]; ownerModuleId?: string | undefined }
  >()
  for (const r of graph.rules ?? []) {
    seenSearchRules.set(r.id, { rule: r })
  }
  for (const m of graph.modules) {
    for (const r of m.rules) {
      const existing = seenSearchRules.get(r.id)
      if (!existing) {
        seenSearchRules.set(r.id, { rule: r, ownerModuleId: m.id })
      } else if (!existing.ownerModuleId) {
        existing.ownerModuleId = m.id
      }
    }
  }

  const searchIndex = [
    ...graph.modules.map((m) => ({
      kind: 'module',
      id: m.id,
      title: `${m.title} (${m.name})`,
      summary: m.summary || m.dir,
      href: `/modules/${encodeURIComponent(m.id)}/index.html`
    })),
    ...graph.modules.flatMap((m) =>
      m.apis.map((a) => ({
        kind: 'api',
        id: a.id,
        title: `${a.name} (${m.id})`,
        summary: a.summary || a.signature,
        href: `/modules/${encodeURIComponent(m.id)}/index.html#api-${encodeURIComponent(a.name)}`
      }))
    ),
    ...graph.types.map((t) => ({
      kind: 'type',
      id: t.id,
      title: t.name,
      summary: t.summary || `${t.fields.length} field(s) in ${t.file}`,
      href: `${t.route}.html`
    })),
    ...graph.documents
      .filter((d) => d.kind !== 'adr')
      .map((d) => ({
        kind: 'doc',
        id: d.file,
        title: d.title,
        summary: d.summary || d.file,
        href: `${d.route}.html`
      })),
    ...graph.decisions.map((d) => ({
      kind: 'adr',
      id: d.id,
      title: `${d.id}: ${d.title}`,
      summary: d.summary,
      href: `${d.route}.html`
    })),
    ...[...seenSearchRules.values()]
      .sort((a, b) => compareStrings(a.rule.id, b.rule.id))
      .map(({ rule, ownerModuleId }) => {
        const docHit = docsByFile.get(rule.source)
        const href = ownerModuleId
          ? `/modules/${encodeURIComponent(ownerModuleId)}/index.html`
          : docHit
            ? `${docHit.route}.html`
            : '/index.html'
        return {
          kind: 'rule',
          id: rule.id,
          title: `${rule.id} (${rule.kind})`,
          summary: rule.summary,
          href
        }
      })
  ]

  const agentIndex = {
    schemaVersion: 2,
    revision: graph.revision,
    dirty: graph.dirty,
    llmsTxt: 'llms.txt',
    llmsFullTxt: 'llms-full.txt',
    modules: graph.modules.map((m) => ({
      id: m.id,
      name: m.name,
      domain: m.domain,
      dir: m.dir,
      summary: m.summary,
      card: `agent/modules/${m.id}.md`,
      apiCount: m.apis.length,
      usedByCount: m.usedBy.length,
      ruleCount: m.rules.length
    }))
  }

  const { llmsTxt, llmsFullTxt } = renderLlmsTxt(graph)

  await writeFile(join(siteDir, 'architecture.graph.json'), json(graph), 'utf8')
  await writeFile(join(siteDir, 'source-index.json'), json(sourceIndex), 'utf8')
  await writeFile(join(siteDir, 'search-index.json'), json(searchIndex), 'utf8')
  await writeFile(join(siteDir, 'agent', 'index.json'), json(agentIndex), 'utf8')
  await writeFile(join(siteDir, 'model.c4'), graph.modelDsl, 'utf8')
  await writeFile(join(siteDir, 'llms.txt'), llmsTxt, 'utf8')
  await writeFile(join(siteDir, 'llms-full.txt'), llmsFullTxt, 'utf8')

  return {
    site: 'site/index.html',
    graph: 'site/architecture.graph.json',
    sourceIndex: 'site/source-index.json',
    llms: 'site/llms.txt',
    llmsFull: 'site/llms-full.txt',
    agentIndex: 'site/agent/index.json',
    modelC4: 'site/model.c4'
  }
}

export const architectureRenderer: ArchitectureRendererPort = {
  renderSite: (options) => publishArchitectureSite(options)
}
