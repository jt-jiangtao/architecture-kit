import { posix } from 'node:path'
import {
  compareStrings,
  REFERENCE_DIGEST_HEADER_PREFIX,
  type ArchitectureGraph,
  type ArchitectureModuleNode,
  type ModuleApi,
  type TypePage
} from '@architecture-kit/core-ir'

export interface RenderReferenceDocsOptions {
  referenceDocsDir?: string | undefined
  extraNativeSources?:
    | ReadonlyArray<{
        dir: string
        title: string
        architectureDoc?: string | undefined
        sources: readonly string[]
      }>
    | undefined
}

function mdTextCell(raw: string): string {
  if (!raw) return '—'
  return raw
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\|/g, '\\|')
    .replace(/<([A-Za-z0-9_.*:/-]+)>/g, '`<$1>`')
    .trim()
}

function mdCodeCell(raw: string): string {
  const cleaned = raw
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/`/g, "'")
    .replace(/\|/g, '\\|')
    .trim()
  return cleaned ? `\`${cleaned}\`` : '—'
}

function makeRootRelHelper(referenceDocsDir: string) {
  const segments = referenceDocsDir
    .replace(/^\/+|\/+$/g, '')
    .split('/')
    .filter(Boolean)
  const prefix = segments.length > 0 ? segments.map(() => '..').join('/') : '.'
  return (repoRelPath: string, label?: string): string => {
    const encoded = repoRelPath.split('/').map(encodeURIComponent).join('/')
    return `[${label ?? repoRelPath}](${prefix}/${encoded})`
  }
}

function groupApisForModule(
  mod: ArchitectureModuleNode
): Array<{ group: string; apis: ModuleApi[] }> {
  const buckets = new Map<string, ModuleApi[]>()
  for (const api of mod.apis) {
    let key = api.subpath ?? ''
    if (!key) {
      const rel = api.file.startsWith(mod.dir + '/') ? api.file.slice(mod.dir.length + 1) : api.file
      const parts = rel.split('/')
      if (mod.kind === 'go') {
        key = parts.length > 1 ? parts[0]! : '.'
      } else if (parts[0] === 'src' && parts.length >= 3) {
        key =
          parts[1] === 'features' && parts.length >= 4
            ? `src/features/${parts[2]!}`
            : `src/${parts[1]!}`
      } else {
        key = posix.dirname(rel)
      }
    }
    const list = buckets.get(key) ?? []
    list.push(api)
    buckets.set(key, list)
  }
  return [...buckets.entries()]
    .sort(([a], [b]) => compareStrings(a, b))
    .map(([group, apis]) => ({
      group,
      apis: [...apis].sort((a, b) => compareStrings(a.name, b.name) || a.line - b.line)
    }))
}

function renderModuleSection(
  mod: ArchitectureModuleNode,
  typesByModule: ReadonlyMap<string, TypePage[]>,
  repoLink: (relPath: string, label?: string) => string,
  options: { includeStructuredTypes: boolean }
): string[] {
  const lines: string[] = [
    `## \`${mod.id}\` — ${mod.title} (\`${mod.name}\`)`,
    '',
    `- **目录与清单**：\`${mod.dir}\`（${repoLink(mod.manifest, posix.basename(mod.manifest))}） · **栈**：\`${mod.kind.toUpperCase()}\``,
    ...(mod.architectureDoc
      ? [`- **模块架构文档**：${repoLink(mod.architectureDoc, mod.architectureDoc)}`]
      : []),
    ...(mod.agentsDoc ? [`- **目录规范**：${repoLink(mod.agentsDoc, mod.agentsDoc)}`] : []),
    `- **依赖统计**：上游依赖 \`${mod.dependsOn.length}\` 个模块，下游消费方 \`${mod.usedBy.length}\` 个模块；业务源文件 \`${mod.sources.length}\` 个，公开导出符号 \`${mod.apis.length}\` 个。`,
    ...(mod.summary ? [`- **职责摘要**：${mod.summary}`] : []),
    ''
  ]

  if (mod.subpaths.length > 0) {
    lines.push(
      `### 公开导出子路径（${mod.subpaths.length}）`,
      '',
      '| 子路径 (`exports`) | 源码入口 / 构建目标 | 条件 (`conditions`) |',
      '| --- | --- | --- |'
    )
    for (const sp of mod.subpaths) {
      const targetCell = sp.source ? repoLink(sp.source, sp.source) : mdCodeCell(sp.target)
      lines.push(
        `| ${mdCodeCell(sp.subpath)} | ${targetCell} | ${mdCodeCell(sp.conditions.join(', '))} |`
      )
    }
    lines.push('')
  }

  if (mod.apis.length > 0) {
    const groups = groupApisForModule(mod)
    lines.push(`### 公开 API 与组件签名全集（${mod.apis.length}）`, '')
    for (const g of groups) {
      if (groups.length > 1) {
        lines.push(`#### 分组：\`${g.group}\`（${g.apis.length}）`, '')
      }
      lines.push('| 符号 | 类别 | 类型签名 | 说明与源码位置 |', '| --- | --- | --- | --- |')
      for (const api of g.apis) {
        const relFile = api.file.startsWith(mod.dir + '/')
          ? api.file.slice(mod.dir.length + 1)
          : api.file
        const loc = `${repoLink(api.file, relFile)}:${api.line}`
        const desc = api.summary ? `${mdTextCell(api.summary)} (${loc})` : loc
        lines.push(
          `| ${mdCodeCell(api.name)} | \`${api.kind}\` | ${mdCodeCell(api.signature)} | ${desc} |`
        )
      }
      lines.push('')
    }
  }

  if (options.includeStructuredTypes) {
    const structuredTypes = (typesByModule.get(mod.id) ?? []).filter((t) => t.fields.length > 0)
    if (structuredTypes.length > 0) {
      lines.push(`### 结构化 Props 与接口字段字典（${structuredTypes.length}）`, '')
      for (const tp of structuredTypes) {
        const relFile = tp.file.startsWith(mod.dir + '/')
          ? tp.file.slice(mod.dir.length + 1)
          : tp.file
        lines.push(
          `#### \`${tp.name}\` (${repoLink(tp.file, relFile)}:${tp.line})${tp.summary ? ` — ${mdTextCell(tp.summary)}` : ''}`,
          '',
          '| 字段 / 参数 | 类型与允许字面量 | 必填 |',
          '| --- | --- | --- |'
        )
        for (const f of tp.fields) {
          lines.push(
            `| ${mdCodeCell(f.path)} | ${mdCodeCell(f.text)} | ${f.optional ? '可选' : '**必填**'} |`
          )
        }
        lines.push('')
      }
    }
  }

  return lines
}

function renderPluginModuleSection(
  mod: ArchitectureModuleNode,
  repoLink: (relPath: string, label?: string) => string
): string[] {
  const pd = mod.pluginDetails
  const lines: string[] = [
    `## \`${mod.id}\` (\`${mod.dir}\`)`,
    '',
    `- **包名**：\`${mod.name}\` · **形态**：\`${pd?.kind ?? 'plugin'}\`${pd ? ` · **插件 ID**：\`${pd.pluginId}\` (\`v${pd.version}\`)` : ''}`,
    ...(mod.architectureDoc
      ? [`- **实现架构文档**：${repoLink(mod.architectureDoc, mod.architectureDoc)}`]
      : []),
    ...(mod.summary ? [`- **核心职责**：${mod.summary}`] : [])
  ]

  if (pd) {
    if (pd.entry) lines.push(`- **激活 / 视图入口**：${repoLink(pd.entry, pd.entry)}`)
    if (pd.catalogFile)
      lines.push(`- **静态目录定义**：${repoLink(pd.catalogFile, pd.catalogFile)}`)
    if (pd.placement) {
      const pref = pd.placement.preferred ? `（首选 \`${pd.placement.preferred}\`）` : ''
      lines.push(
        `- **运行位置 (\`placement\`)**：${pd.placement.locations.map((l) => `\`${l}\``).join(', ') || '—'}${pref}`
      )
    }
    if (pd.providesTo.length > 0) {
      lines.push(
        `- **服务对象 (\`providesTo\`)**：${pd.providesTo.map((p) => `\`${p}\``).join(', ')}`
      )
    }
    if (pd.requires.length > 0) {
      lines.push(
        `- **所需宿主权限 (\`requires\`)**：${pd.requires.map((r) => `\`${r}\``).join(', ')}`
      )
    } else if (pd.kind === 'native-plugin') {
      lines.push(`- **所需宿主权限 (\`requires\`)**：无额外宿主特权声明`)
    }
    if (pd.activation.length > 0) {
      lines.push(
        `- **按需激活事件 (\`activation\`)**：${pd.activation.map((a) => `\`${a}\``).join(', ')}`
      )
    }
    if (pd.contributions.length > 0) {
      lines.push(
        `- **清单贡献点 (\`contributions\`)**：${pd.contributions
          .map((c) => `\`${c.kind}:${c.id}\`${c.modelName ? ` (model: \`${c.modelName}\`)` : ''}`)
          .join(', ')}`
      )
    }
    if (pd.contextProviders.length > 0) {
      lines.push(
        `- **上下文提供器 (\`contextProviders\`)**：${pd.contextProviders
          .map(
            (cp) =>
              `\`${cp.id}\` (kinds: ${cp.kinds.map((k) => `\`${k}\``).join('/')}${cp.maxOutputBytes ? `, maxOutputBytes=${cp.maxOutputBytes}` : ''})`
          )
          .join(', ')}`
      )
    }
    if (pd.sessionViews.length > 0) {
      lines.push(
        `- **会话渲染视图 (\`sessionViews\`)**：${pd.sessionViews
          .map((sv) => `\`${sv.id}\`${sv.titleKey ? ` (${mdTextCell(sv.titleKey)})` : ''}`)
          .join(', ')}`
      )
    }
    if (pd.skills.length > 0) {
      lines.push(`- **随包技能 (\`skills/\`)**：${pd.skills.map((s) => repoLink(s, s)).join(', ')}`)
    }
  }

  lines.push(
    `- **源码文件清单（${mod.sources.length}）**：${
      mod.sources.length > 0
        ? mod.sources
            .map((s) => repoLink(s, s.startsWith(mod.dir + '/') ? s.slice(mod.dir.length + 1) : s))
            .join(', ')
        : '—'
    }`,
    ''
  )

  if (pd && pd.tools.length > 0) {
    lines.push(`### 暴露工具与入参 Schema 明细（${pd.tools.length}）`, '')
    for (const tool of pd.tools) {
      const metaBadges = [
        ...(tool.modelName ? [`modelName: \`${tool.modelName}\``] : []),
        ...(tool.version !== undefined ? [`v${tool.version}`] : []),
        ...(tool.risk ? [`risk: \`${tool.risk}\``] : []),
        ...(tool.timeoutMs !== undefined ? [`timeout: \`${tool.timeoutMs}ms\``] : []),
        ...(tool.sideEffects ? [`sideEffects: \`${tool.sideEffects}\``] : [])
      ].join(' · ')
      lines.push(
        `#### \`${tool.id}\``,
        '',
        ...(metaBadges ? [`- **执行属性**：${metaBadges}`] : []),
        ...(tool.description ? [`- **行为契约**：${mdTextCell(tool.description)}`] : [])
      )
      if (tool.properties.length > 0) {
        lines.push(
          '',
          '| 参数名 | 类型 | 必填 | 约束 / 枚举范围 / 说明 |',
          '| --- | --- | --- | --- |'
        )
        for (const prop of tool.properties) {
          const extra = [prop.constraints, prop.description].filter(Boolean).join(' — ')
          lines.push(
            `| ${mdCodeCell(prop.name)} | ${mdCodeCell(prop.type)} | ${prop.required ? '**必填**' : '可选'} | ${extra ? mdTextCell(extra) : '—'} |`
          )
        }
      } else {
        lines.push(`- **入参 Schema**：空对象 \`{}\`（无参数）`)
      }
      lines.push('')
    }
  }

  return lines
}

export function renderReferenceDocs(
  graph: ArchitectureGraph,
  options: RenderReferenceDocsOptions = {}
): ReadonlyMap<string, string> {
  const refDir = options.referenceDocsDir ?? 'docs/architecture/reference'
  const digest = graph.sourceDigest ?? 'uncomputed'
  const digestHeader = `${REFERENCE_DIGEST_HEADER_PREFIX}${digest} -->`
  const repoLink = makeRootRelHelper(refDir)

  const moduleById = new Map(graph.modules.map((m) => [m.id, m]))
  const typesByModule = new Map<string, TypePage[]>()
  for (const tp of [...graph.types].sort(
    (a, b) => compareStrings(a.name, b.name) || compareStrings(a.file, b.file)
  )) {
    if (tp.fields.length === 0 || tp.kind === 'function') continue
    const ownerMod = moduleById.get(tp.moduleId)
    if (
      ownerMod &&
      ownerMod.dir !== '.' &&
      tp.file !== ownerMod.dir &&
      !tp.file.startsWith(ownerMod.dir + '/')
    ) {
      continue
    }
    const list = typesByModule.get(tp.moduleId) ?? []
    list.push(tp)
    typesByModule.set(tp.moduleId, list)
  }

  const modsSorted = [...graph.modules].sort(
    (a, b) => compareStrings(a.domain, b.domain) || compareStrings(a.id, b.id)
  )

  const uiMods = modsSorted.filter((m) => m.domain === 'packages/ui' || m.id === 'session-view-ui')
  const workbenchUiMods = modsSorted.filter(
    (m) => m.domain === 'packages/workbench' && m.id === 'workbench-ui'
  )
  const workbenchCoreAndFeaturesMods = modsSorted.filter(
    (m) =>
      m.domain === 'packages/workbench' && m.id !== 'session-view-ui' && m.id !== 'workbench-ui'
  )
  const pluginInfraMods = modsSorted.filter((m) => m.domain === 'packages/plugins')
  const firstPartyPluginMods = modsSorted.filter((m) => m.domain === 'plugins')
  const platformAndRestMods = modsSorted.filter(
    (m) =>
      m.domain !== 'packages/ui' &&
      m.domain !== 'packages/workbench' &&
      m.domain !== 'packages/plugins' &&
      m.domain !== 'plugins'
  )

  const totalApis = modsSorted.reduce((acc, m) => acc + m.apis.length, 0)
  const totalStructuredTypes = [...typesByModule.values()].reduce(
    (acc, list) => acc + list.length,
    0
  )
  const totalPluginTools = firstPartyPluginMods.reduce(
    (acc, m) => acc + (m.pluginDetails?.tools.length ?? 0),
    0
  )
  const extraNative = options.extraNativeSources ?? []
  const totalExtraNativeFiles = extraNative.reduce((acc, n) => acc + n.sources.length, 0)
  const totalSources =
    modsSorted.reduce((acc, m) => acc + m.sources.length, 0) + totalExtraNativeFiles

  const out = new Map<string, string>()

  // 1. README.md
  out.set(
    'README.md',
    [
      digestHeader,
      '# 代码级接口、插件 Schema 与全量源文件参考全集',
      '',
      '本目录由 `architecture-kit` 从当前工作树 TypeScript / Go AST、`package.json#exports`、`plugin.json`、`session-renderer.json` 与 `src/catalog.ts` **确定性编译生成**，并由 `pnpm kit:check` 通过输入源 SHA-256 摘要强制校验零漂移（严禁手改本目录文件；修改源码或 `ARCHITECTURE.md` 后运行 `pnpm kit:generate` 刷新）。',
      '',
      '## 全仓覆盖统计（100% 自动核账）',
      '',
      `- **已纳管源码模块**：\`${modsSorted.length}\` 个${extraNative.length > 0 ? ` + \`${extraNative.length}\` 个原生辅助工程` : ''}`,
      `- **业务源码文件总数**：\`${totalSources}\` 个（100% 归属到模块与目录，见 [source-file-inventory.md](source-file-inventory.md)）`,
      `- **公开导出 API / 组件 / 函数签名**：\`${totalApis}\` 个（零截断）`,
      `- **结构化 Props / 接口字段表**：\`${totalStructuredTypes}\` 个`,
      `- **第一方插件静态工具 Schema**：\`${totalPluginTools}\` 个（跨 \`${firstPartyPluginMods.length}\` 个插件）`,
      '',
      '## 分卷导航',
      '',
      '| 参考分卷 | 覆盖范围 | 解决的具体查阅需求 |',
      '| --- | --- | --- |',
      '| [UI 设计系统与基础组件接口全集](ui-component-interfaces.md) | `ui-tokens`、`ui-icons`、`i18n`、`ui-components`（36 组件族）、`session-view-ui` | 查询每个公开子路径导出的组件、Hooks 及全部 `*Props` 字段类型、允许字面量与必填性。 |',
      '| [共享工作台视图库（workbench-ui）接口全集](workbench-ui-interfaces.md) | `workbench-ui`（38 导出子路径：33 TS/JS + 5 CSS） | 查询工作台全量业务视图组件、Environment 注入端口与结构化 `*Props` 字段。 |',
      '| [共享工作台核心与切片（core & features）接口全集](workbench-interfaces.md) | `workbench-core`、`workbench-features`（6 大业务切片） | 查询无头核心模型、Provider 工厂、宿主注入端口与跨端业务切片签名。 |',
      '| [插件基础设施与 17 第一方插件工具全集](plugin-catalog-and-tools.md) | `packages/plugins/*`（4 包）+ `plugins/*`（17 个第一方插件） | 查询每个插件的 `plugin.json` 权限/位置/激活事件、会话视图、随包 Skill 及 `catalog.ts` 每个工具的 JSON Schema 参数表。 |',
      '| [Go 平台内核、跨端通信与宿主应用 API 全集](platform-and-contracts-api.md) | `agent-contracts`、`agent-platform`（15 Go 子包）、`communication`（5 包）、`foundation`（4 包）、`apps/*`、`mcp-servers/*` | 查询 Go 内核全部 15 个子包公开函数/结构体、跨端协议 SDK、基础原语库与应用入口 API。 |',
      '| [全仓业务源文件归属总账](source-file-inventory.md) | 全部 49 个模块 + 原生 SwiftPM 工程的逐文件清单 | 逐目录核对每一个非测试源码文件的归属模块与对应 `ARCHITECTURE.md` 入口，确保 100% 代码覆盖无死角。 |',
      ''
    ].join('\n')
  )

  const docFileSet = new Set(graph.documents.map((d) => d.file))
  const hasWorkbenchSubsystemDoc = docFileSet.has('docs/architecture/subsystems/workbench.md')
  const hasPluginSubsystemDoc = docFileSet.has('docs/architecture/subsystems/plugin-ecosystem.md')

  // 2. ui-component-interfaces.md
  const uiLines: string[] = [
    digestHeader,
    '# UI 设计系统与基础组件库接口全集',
    '',
    '本卷完整收录 `packages/ui/*`（`i18n`、`ui-components`、`ui-icons`、`ui-tokens`）与 `packages/workbench/session-view-ui` 的全部公开导出子路径、组件与函数签名，以及所有结构化 `*Props` / 接口字段定义（零截断）。内部设计约束与状态不变量请配合阅读各包根目录 `ARCHITECTURE.md`。',
    '',
    '> 返回 [参考全集首页](README.md)',
    ''
  ]
  for (const mod of uiMods) {
    uiLines.push(
      ...renderModuleSection(mod, typesByModule, repoLink, { includeStructuredTypes: true })
    )
  }
  out.set('ui-component-interfaces.md', uiLines.join('\n').trimEnd() + '\n')

  // 3a. workbench-ui-interfaces.md
  const wbUiLines: string[] = [
    digestHeader,
    '# 共享工作台视图库（`workbench-ui`）接口与 Props 全集',
    '',
    `本卷完整收录 \`packages/workbench/ui\` 的全部公开导出子路径、业务视图组件签名及 Environment / Props 结构化字段定义（零截断）。跨包协作与状态不变量见包内 \`ARCHITECTURE.md\`${hasWorkbenchSubsystemDoc ? ` 与 ${repoLink('docs/architecture/subsystems/workbench.md', '工作台子系统手册')}` : ''}。`,
    '',
    `> 返回 [参考全集首页](README.md) · [工作台核心与业务切片接口](workbench-interfaces.md)${hasWorkbenchSubsystemDoc ? ` · ${repoLink('docs/architecture/subsystems/workbench.md', '工作台子系统手册')}` : ''}`,
    ''
  ]
  for (const mod of workbenchUiMods) {
    wbUiLines.push(
      ...renderModuleSection(mod, typesByModule, repoLink, { includeStructuredTypes: true })
    )
  }
  out.set('workbench-ui-interfaces.md', wbUiLines.join('\n').trimEnd() + '\n')

  // 3b. workbench-interfaces.md
  const wbLines: string[] = [
    digestHeader,
    '# 共享工作台核心与业务切片（`workbench-core` & `workbench-features`）接口全集',
    '',
    `本卷完整收录 \`packages/workbench/{core,features}\` 的全部公开子路径、Provider 与工厂函数签名，以及宿主注入 Port / 领域模型结构化字段定义（零截断；视图层组件请查阅 [workbench-ui-interfaces.md](workbench-ui-interfaces.md)）。跨包协作见各包 \`ARCHITECTURE.md\`${hasWorkbenchSubsystemDoc ? ` 与 ${repoLink('docs/architecture/subsystems/workbench.md', '工作台子系统手册')}` : ''}。`,
    '',
    `> 返回 [参考全集首页](README.md) · [工作台视图库接口](workbench-ui-interfaces.md)${hasWorkbenchSubsystemDoc ? ` · ${repoLink('docs/architecture/subsystems/workbench.md', '工作台子系统手册')}` : ''}`,
    ''
  ]
  for (const mod of workbenchCoreAndFeaturesMods) {
    wbLines.push(
      ...renderModuleSection(mod, typesByModule, repoLink, { includeStructuredTypes: true })
    )
  }
  out.set('workbench-interfaces.md', wbLines.join('\n').trimEnd() + '\n')

  // 4. plugin-catalog-and-tools.md
  const plgLines: string[] = [
    digestHeader,
    '# 插件基础设施与 17 个第一方插件工具契约全集',
    '',
    '本卷分为两部分：第一部分收录 `packages/plugins/*`（契约、SDK、管理器与 Node 双运行器宿主）的全部公开接口；第二部分逐一解析 `plugins/*` 下全部 **17 个第一方插件**的清单声明（`plugin.json` / `session-renderer.json`）、所需宿主权限、激活条件、随包技能、源码文件清单及 `src/catalog.ts` 中每个工具的完整 JSON Schema 参数定义。每个插件的内部状态流、限额常量与错误处理详见各自目录下的 `ARCHITECTURE.md`。',
    '',
    `> 返回 [参考全集首页](README.md)${hasPluginSubsystemDoc ? ` · ${repoLink('docs/architecture/subsystems/plugin-ecosystem.md', '插件生态子系统手册')}` : ''}`,
    '',
    '# 第一部分：插件基础设施包（`packages/plugins/*`）',
    ''
  ]
  for (const mod of pluginInfraMods) {
    plgLines.push(
      ...renderModuleSection(mod, typesByModule, repoLink, { includeStructuredTypes: true })
    )
  }
  plgLines.push('# 第二部分：全部 17 个第一方插件清单与工具 Schema 明细（`plugins/*`）', '')
  for (const mod of firstPartyPluginMods) {
    plgLines.push(...renderPluginModuleSection(mod, repoLink))
  }
  out.set('plugin-catalog-and-tools.md', plgLines.join('\n').trimEnd() + '\n')

  // 5. platform-and-contracts-api.md
  const platLines: string[] = [
    digestHeader,
    '# Go 平台内核、跨端通信、基础设施与宿主应用 API 全集',
    '',
    '本卷完整收录 `packages/agent/*`（含 `agent-platform` 全部 15 个 Go 子包公开符号）、`packages/communication/*`（TS/Go 双端契约与客户端 SDK）、`packages/foundation/*`（能力契约、多层配置、基础原语与遥测）、`apps/*` 及 `mcp-servers/*` 的公开导出符号与核心结构化接口定义。',
    '',
    '> 返回 [参考全集首页](README.md)',
    ''
  ]
  for (const mod of platformAndRestMods) {
    platLines.push(
      ...renderModuleSection(mod, typesByModule, repoLink, { includeStructuredTypes: true })
    )
  }
  out.set('platform-and-contracts-api.md', platLines.join('\n').trimEnd() + '\n')

  // 6. source-file-inventory.md
  const invLines: string[] = [
    digestHeader,
    '# 全仓业务源文件 100% 归属总账',
    '',
    `本卷对全仓全部 **${modsSorted.length} 个源码模块**${extraNative.length > 0 ? `及 **${extraNative.length} 个原生工程**` : ''}共 **${totalSources} 个非测试业务源文件**建立按目录聚合的可核对总账，确保任意源码文件均有明确的所属模块与对应的 \`ARCHITECTURE.md\` 内部实现文档。`,
    '',
    '> 返回 [参考全集首页](README.md)',
    '',
    '## 模块源文件数量总览',
    '',
    '| 模块 ID | 目录 | 栈 | 源文件数 | 公开 API 数 | 模块 `ARCHITECTURE.md` |',
    '| --- | --- | --- | --- | --- | --- |'
  ]
  for (const mod of modsSorted) {
    const archCell = mod.architectureDoc ? repoLink(mod.architectureDoc, 'ARCHITECTURE.md') : '—'
    invLines.push(
      `| \`${mod.id}\` | \`${mod.dir}\` | \`${mod.kind.toUpperCase()}\` | ${mod.sources.length} | ${mod.apis.length} | ${archCell} |`
    )
  }
  for (const nat of extraNative) {
    const archCell = nat.architectureDoc ? repoLink(nat.architectureDoc, 'ARCHITECTURE.md') : '—'
    invLines.push(
      `| \`native:${posix.basename(nat.dir)}\` | \`${nat.dir}\` | \`SWIFT\` | ${nat.sources.length} | — | ${archCell} |`
    )
  }
  invLines.push('', '## 各模块逐目录源文件清单', '')

  for (const mod of modsSorted) {
    invLines.push(`### \`${mod.id}\` (\`${mod.dir}\` · ${mod.sources.length} files)`, '')
    if (mod.sources.length === 0) {
      invLines.push('- *(无独立编译源码文件)*', '')
      continue
    }
    const bySubdir = new Map<string, string[]>()
    for (const src of mod.sources) {
      const rel = src.startsWith(mod.dir + '/') ? src.slice(mod.dir.length + 1) : src
      const dirKey = posix.dirname(rel)
      const list = bySubdir.get(dirKey) ?? []
      list.push(src)
      bySubdir.set(dirKey, list)
    }
    for (const [subDir, files] of [...bySubdir.entries()].sort(([a], [b]) =>
      compareStrings(a, b)
    )) {
      const fileLinks = files.map((f) => repoLink(f, posix.basename(f))).join(', ')
      invLines.push(
        `- \`${subDir === '.' ? mod.dir : `${mod.dir}/${subDir}`}/\` (${files.length}): ${fileLinks}`
      )
    }
    invLines.push('')
  }

  for (const nat of extraNative) {
    invLines.push(`### \`${nat.title}\` (\`${nat.dir}\` · ${nat.sources.length} files)`, '')
    const bySubdir = new Map<string, string[]>()
    for (const src of nat.sources) {
      const rel = src.startsWith(nat.dir + '/') ? src.slice(nat.dir.length + 1) : src
      const dirKey = posix.dirname(rel)
      const list = bySubdir.get(dirKey) ?? []
      list.push(src)
      bySubdir.set(dirKey, list)
    }
    for (const [subDir, files] of [...bySubdir.entries()].sort(([a], [b]) =>
      compareStrings(a, b)
    )) {
      const fileLinks = files.map((f) => repoLink(f, posix.basename(f))).join(', ')
      invLines.push(
        `- \`${subDir === '.' ? nat.dir : `${nat.dir}/${subDir}`}/\` (${files.length}): ${fileLinks}`
      )
    }
    invLines.push('')
  }

  out.set('source-file-inventory.md', invLines.join('\n').trimEnd() + '\n')

  return out
}
