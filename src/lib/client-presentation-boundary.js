import { injectClientCarrierHtml, installClientScriptCarriers } from './client-script-carrier.js'
import {
  CLIENT_PRESENTATION_PRELUDE,
  resolveVisionModePair,
} from './client-presentation-boundary-main.js'
import {
  installClientHostCompatibility,
} from './client-host-compat-prelude.js'
import { installVisionModelVisibilityBoundary } from './vision-model-visibility-boundary.js'

const CLIENT_PRESENTATION_MARK = 'data-vision-router-presentation-boundary'

export {
  CLIENT_PRESENTATION_PRELUDE,
  resolveVisionModePair,
}

export function injectClientPresentationBoundary(html) {
  return injectClientCarrierHtml(html, CLIENT_PRESENTATION_MARK, CLIENT_PRESENTATION_PRELUDE)
}

export function installClientPresentationBoundary(ctx) {
  installClientScriptCarriers(ctx, {
    marker: CLIENT_PRESENTATION_MARK,
    prelude: CLIENT_PRESENTATION_PRELUDE,
    label: 'vision-router: client presentation boundary',
    injectHtml: injectClientPresentationBoundary,
  })
  // Keep Host-version compatibility in its own capability-detected prelude.
  // This lets the large legacy client factory stay byte-stable while alpha/new
  // Hosts expose their current Remote/Connection seams to it.
  installClientHostCompatibility(ctx)
  // #286 keeps real wrapper routes registered while hiding only confidently
  // owned wrappers from DSH's stock model-selection presentation. Compose that
  // presentation boundary here so v2 can retain its hardened script-marker
  // injector without duplicating the large composer implementation.
  installVisionModelVisibilityBoundary(ctx)
}
