import { isOffloadedImageBlock, offloadedImagePlaceholder } from './image-offload-compat.js'
import { visionHttpSystemMessage } from './vision-http-request-controls.js'

// Format exactly the current Core HTTP wire projection. Undefined means a
// retained image could not be delivered; the caller must not send a
// text-only downgrade. Attachment reads remain lazy and Host-owned.
export async function serializeVisionHttpMessages({
  options, getAttachments, throwIfVisionTaskAborted,
  downscaleEnabled, downscaleImage, downscaleMaxPixels, toOpenAIContent,
}) {
  let attachments
  // GenerateOptions.system is the one-shot system slot and precedes
  // any system-role messages already in Host-built conversation history.
  const systemMessage = visionHttpSystemMessage(options.system)
  const openAIMessages = systemMessage === undefined ? [] : [systemMessage]
  for (const message of options.messages ?? []) {
    if (!message || !Array.isArray(message.content)) continue
    const content = []
    for (const block of message.content) {
      if (block?.type === 'image') {
        if (isOffloadedImageBlock(block)) {
          content.push({ type: 'text', text: offloadedImagePlaceholder(block) })
          continue
        }
        try {
          throwIfVisionTaskAborted(options.signal)
          attachments ??= getAttachments()
          if (!block.attachment || typeof attachments?.readImage !== 'function') {
            throw new Error('retained image reader unavailable')
          }
          const stored = await attachments.readImage(block.attachment, options.signal)
          throwIfVisionTaskAborted(options.signal)
          // Last-mile guard: never send oversized images to the vision
          // endpoint — encoder cost scales with pixels and dominates
          // tool-call latency on retina screenshots.
          let bytes = stored?.data
          if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) {
            throw new Error('retained image has no data')
          }
          if (downscaleEnabled()) {
            bytes = await downscaleImage(bytes, downscaleMaxPixels(), { signal: options.signal })
            throwIfVisionTaskAborted(options.signal)
          }
          content.push(...toOpenAIContent([block], () => bytes))
        } catch (error) {
          throwIfVisionTaskAborted(options.signal, error)
          // A text-only reply would incorrectly imply that retained pixels were sent.
          return undefined
        }
      } else if (block && block.type === 'tool-result') {
        // The OpenAI wire has no tool-call frames to hang a `role: tool`
        // message on, so fold nested tool-result content into this user
        // message: otherwise the vision model silently loses tool text
        // AND nested tool-result images.
        const parts = []
        for (const nested of Array.isArray(block.content) ? block.content : []) {
          if (nested && nested.type === 'text' && typeof nested.text === 'string') {
            parts.push(nested.text)
          } else if (nested && nested.type === 'image') {
            if (isOffloadedImageBlock(nested)) {
              parts.push(offloadedImagePlaceholder(nested))
            } else {
              const attachment = nested.attachment || {}
              const id = attachment.attachmentId || attachment.id || 'unknown'
              parts.push(
                `[attached image: ${id}] this tool result contained an image; ` +
                  'inspect it with vision_describe (or re-read it with read_image)',
              )
            }
          }
        }
        if (parts.length > 0) {
          const call = typeof block.toolCallId === 'string' ? block.toolCallId : ''
          content.push({ type: 'text', text: `[tool result${call ? ` ${call}` : ''}]\n${parts.join('\n')}` })
        }
      } else if (block && block.type === 'text' && typeof block.text === 'string') {
        content.push({ type: 'text', text: block.text })
      }
    }
    if (content.length > 0) openAIMessages.push({ role: message.role, content })
  }
  return openAIMessages
}
