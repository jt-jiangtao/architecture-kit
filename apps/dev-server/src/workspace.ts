import { join, posix, relative, sep } from 'node:path'
import { realpath, writeFile } from 'node:fs/promises'
import { compareStrings } from '@architecture-kit/core-ir'
import type { ResolvedConfig, ScanEntry } from '@architecture-kit/ports'
import { current, ensureDirectory, markCurrent, readGraph } from '@architecture-kit/runtime'

export { current, markCurrent, readGraph }

export async function initDocs(
  config: ResolvedConfig,
  configFile: string,
  options: { force?: boolean | undefined; modules?: ScanEntry[] | undefined } = {}
) {
  const dir = await ensureDirectory(config.root, 'docs/architecture')
  const ref = (path: string) =>
    relative(dir, join(config.root, path)).split(sep).map(encodeURIComponent).join('/')

  const relCfg = relative(config.root, configFile).split(sep).join('/')
  const args =
    relCfg && relCfg !== 'architecture-kit.config.json'
      ? ` --config '${relCfg.replaceAll("'", "'\"'\"'")}'`
      : ''
  const cli = 'pnpm exec architecture-kit architecture'

  const modules = options.modules ?? config.flows.architecture?.modules ?? []
  const byDomain = new Map<string, ScanEntry[]>()
  for (const mod of modules) {
    const list = byDomain.get(mod.domain) ?? []
    list.push(mod)
    byDomain.set(mod.domain, list)
  }

  const domainSections: string[] = []
  for (const [domain, items] of [...byDomain.entries()].sort(([a], [b]) => compareStrings(a, b))) {
    const sorted = [...items].sort((a, b) => compareStrings(a.id, b.id))
    const rows: string[] = [
      `### \`${domain}\``,
      '',
      '| 模块 ID | 包 / 模块名 | 入口清单 | 架构说明 |',
      '| --- | --- | --- | --- |'
    ]
    for (const m of sorted) {
      const archCandidate = m.dir === '.' ? 'ARCHITECTURE.md' : posix.join(m.dir, 'ARCHITECTURE.md')
      const hasArch =
        (await realpath(join(config.root, archCandidate)).catch(() => null)) ===
        join(config.root, archCandidate)
      const archCell = hasArch ? `[ARCHITECTURE.md](${ref(archCandidate)})` : '—'
      rows.push(
        `| \`${m.id}\` | \`${m.name}\` | [${m.manifest}](${ref(m.manifest)}) | ${archCell} |`
      )
    }
    domainSections.push(rows.join('\n'))
  }

  const refDocsDir = config.flows.architecture?.docsPolicy?.referenceDocsDir
  const refSection = refDocsDir
    ? [
        '## 代码级接口与源文件参考全集',
        `全量公开 API、组件 \`Props\` 字段、17 插件工具 Schema 与源文件归属总账见 [${posix.join(refDocsDir, 'README.md')}](${ref(posix.join(refDocsDir, 'README.md'))})。`
      ]
    : []

  const text = [
    '# 架构工作区',
    '本仓库统一采用标准三件套组织架构与开发规范：`AGENTS.md`（目录级行动红线）、`ARCHITECTURE.md`（模块边界、数据流、代码地图与关键不变量）以及公开接口标准注释 / `docs/adr/`。模块依赖、公开契约与门禁规则由 `architecture-kit` 从源码与工程配置自动编译。',
    ...refSection,
    ...(domainSections.length > 0 ? ['## 模块目录', ...domainSections] : []),
    '## 常用命令（人类与 Agent 共用）',
    [
      `    ${cli} context <path...>${args}`,
      `    ${cli} check${args}`,
      `    ${cli} generate${args}`,
      `    ${cli} watch${args}`,
      `    ${cli} mcp${args}`
    ].join('\n\n'),
    'Agent 在修改代码前，可调用 CLI `architecture context <path...>` 或 MCP `get_change_context` 一次性获取目标路径所属模块、下游消费者、命中的 `layers/gates` 架构红线与最小验证命令；通过 `search_architecture`、`list_modules`、`get_module`、`read_doc`、`lookup_symbol`、`lookup_type` 按需下钻。',
    `本机预览地址 \`http://127.0.0.1:4192/\` 在 \`watch\` 运行期间可用。最近发布指针 \`${config.storage.root}/architecture/current.json\` 指向 \`${config.storage.root}/architecture/<runId>/<roundId>/${config.storage.output}/site/\`（内含静态门户、\`llms.txt\` 与 \`agent/modules/<id>.md\` 模块作战卡）。`
  ].join('\n\n')

  const readmePath = join(dir, 'README.md')
  if (options.force) {
    await writeFile(readmePath, text + '\n', 'utf8')
    return
  }
  try {
    await writeFile(readmePath, text + '\n', { flag: 'wx' })
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
  }
}
