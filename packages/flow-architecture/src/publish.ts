import type { FactSnapshot } from '@architecture-kit/core-ir'
import type {
  ArchitectureCollectorPort,
  ArchitectureRendererPort,
  GateConfig,
  ModuleArtifacts,
  ScanEntry
} from '@architecture-kit/ports'

export async function publishArchitectureModule({
  root,
  modules,
  facts,
  gate,
  output,
  signal,
  preview,
  collector,
  renderer
}: {
  root: string
  modules?: ScanEntry[] | undefined
  facts?: FactSnapshot | undefined
  gate?: GateConfig | undefined
  output: string
  signal: AbortSignal
  preview: boolean
  collector: ArchitectureCollectorPort
  renderer: ArchitectureRendererPort
}): Promise<ModuleArtifacts> {
  const { graph, previewSources } = await collector.collect(root, {
    ...(modules ? { modules } : {}),
    ...(facts ? { facts } : {}),
    ...(gate ? { gate } : {}),
    preview,
    signal
  })
  return renderer.renderSite({
    root,
    graph,
    output,
    preview,
    ...(previewSources ? { previewSources } : {}),
    signal
  })
}
