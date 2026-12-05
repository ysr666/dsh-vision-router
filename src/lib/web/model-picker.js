import { installClientHostCompatibility } from '../client-host-compat-prelude.js'
import { installVisionModelVisibilityBoundary } from '../vision-model-visibility-boundary.js'
import { installWrapperScopeClientPrelude } from '../wrapper-scope-client-prelude.js'

export function installVisionModelPickerPresentation(ctx) {
  installClientHostCompatibility(ctx)
  return ctx
}

export function installVisionModelPickerControls(ctx) {
  installVisionModelVisibilityBoundary(ctx)
  installWrapperScopeClientPrelude(ctx)
  return ctx
}

export function installVisionModelPicker(ctx) {
  installVisionModelPickerPresentation(ctx)
  installVisionModelPickerControls(ctx)
  return ctx
}
