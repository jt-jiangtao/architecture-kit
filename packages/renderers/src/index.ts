import { ContainerModule } from 'inversify'
import { DI_TOKENS } from '@architecture-kit/ports'
import { architectureRenderer } from './site-html.js'

export * from './markdown.js'
export * from './agent-artifacts.js'
export * from './reference-docs.js'
export * from './svg-graph.js'
export * from './sarif.js'
export * from './site-html.js'

export const renderersContainerModule = new ContainerModule((options) => {
  options.bind(DI_TOKENS.ArchitectureRenderer).toConstantValue(architectureRenderer)
})
