import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve, sep } from 'node:path'
import {
  runAgentSecretsScan,
  runDocsCheck,
  runManagedHostScript,
  runSkillsCheck,
  runTestGuard,
  runWorkflowGarden
} from '@architecture-kit/agent-tooling'

const AGENT_SUBCOMMANDS = new Set([
  'configure',
  'check',
  'capture',
  'tools',
  'guard',
  'secrets',
  'docs',
  'skills',
  'garden'
])

export function isDirectAgentInvocation(argv: string[]): boolean {
  return (
    argv[0] === 'agent' &&
    typeof argv[1] === 'string' &&
    !argv.includes('--help') &&
    !argv.includes('-h') &&
    AGENT_SUBCOMMANDS.has(argv[1])
  )
}

function readConfiguredChangesDir(targetRoot: string, configFile: string): string | undefined {
  try {
    const absConfig = resolve(configFile)
    if (!existsSync(absConfig)) return undefined
    const rootRaw = JSON.parse(readFileSync(absConfig, 'utf8')) as { agent?: unknown }
    if (typeof rootRaw.agent !== 'string' || !rootRaw.agent.trim()) return undefined
    const agentPath = resolve(targetRoot, rootRaw.agent)
    if (!agentPath.startsWith(targetRoot + sep) || !existsSync(agentPath)) return undefined
    const agentRaw = JSON.parse(readFileSync(agentPath, 'utf8')) as { changesDir?: unknown }
    if (typeof agentRaw.changesDir === 'string' && agentRaw.changesDir.trim()) {
      const candidate = agentRaw.changesDir.trim()
      if (!candidate.startsWith('/') && !candidate.split('/').includes('..')) {
        return candidate
      }
    }
  } catch {
    // Ignore malformed config in fast direct agent command path
  }
  return undefined
}

export function runAgentCommand(argv: string[]): number {
  const sub = argv[1]!
  const rest = argv.slice(2)
  let configFile = 'architecture-kit.config.json'
  const cleanedRest: string[] = []
  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i]!
    if (arg === '--config' && rest[i + 1]) {
      configFile = rest[i + 1]!
      i += 1
    } else if (arg.startsWith('--config=')) {
      configFile = arg.slice('--config='.length)
    } else {
      cleanedRest.push(arg)
    }
  }
  const targetRoot = resolve(dirname(configFile))
  if (sub === 'garden') {
    const changesDir = readConfiguredChangesDir(targetRoot, configFile)
    return runWorkflowGarden(targetRoot, cleanedRest, changesDir ? { changesDir } : {})
  }
  if (sub === 'secrets') return runAgentSecretsScan(targetRoot)
  if (sub === 'skills') return runSkillsCheck(targetRoot)
  if (sub === 'docs') {
    const all = cleanedRest.includes('--all')
    const online = cleanedRest.includes('--online')
    const paths = cleanedRest.filter((arg) => !arg.startsWith('-'))
    return runDocsCheck(targetRoot, { all, online, paths })
  }
  if (sub === 'guard') {
    const mode = cleanedRest[0]
    if (mode !== 'check' && mode !== 'hook') {
      throw new Error('Usage: architecture-kit agent guard <check|hook>')
    }
    return runTestGuard(targetRoot, mode)
  }
  if (sub === 'tools') {
    return runManagedHostScript(targetRoot, 'agent-development-tools.mjs', cleanedRest)
  }
  return runManagedHostScript(targetRoot, 'codex-development.mjs', [sub, ...cleanedRest])
}
