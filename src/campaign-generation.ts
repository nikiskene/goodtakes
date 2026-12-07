import { cloud } from './Profile'
import { downloadSource } from './calendar-store'
import { BrowserSession } from './web/session'

export type SuggestedCut = { start: number; end: number }
export type CampaignReel = SuggestedCut & { post: { title: string; channel: string; copy: string }; language: string }
export type Evidence = {
  id: string
  name: string
  kind: 'text' | 'photo' | 'video' | 'audio'
  text?: string
  duration?: number
  image?: string
  quotes?: string[]
}
export type GeneratedPost = {
  title: string
  channel: string
  copy: string
  source: string
  stage?: string
  followUp?: boolean
  evidence?: string
} & ({ format: 'text' } | { format: 'quote'; quote: string; quoteSource: string; attribution: string }
  | ({ format: 'reel' } & SuggestedCut))

export function jpegThumbnail(file: File) {
  return new Promise<string>((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const photo = new Image()
    photo.onload = () => {
      try {
        const canvas = document.createElement('canvas')
        const scale = Math.min(1, 768 / Math.max(photo.naturalWidth, photo.naturalHeight))
        canvas.width = Math.max(1, Math.round(photo.naturalWidth * scale))
        canvas.height = Math.max(1, Math.round(photo.naturalHeight * scale))
        const context = canvas.getContext('2d')
        if (!context) throw new Error('Photo previews are unavailable.')
        context.drawImage(photo, 0, 0, canvas.width, canvas.height)
        let image = canvas.toDataURL('image/jpeg', 0.72)
        if (image.length > 180000) image = canvas.toDataURL('image/jpeg', 0.4)
        if (image.length > 180000) throw new Error('Photo preview was too large.')
        resolve(image)
      } catch (failure) { reject(failure) }
      finally { URL.revokeObjectURL(url) }
    }
    photo.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not decode this photo.')) }
    photo.src = url
  })
}

function videoThumbnail(file: File) {
  return new Promise<string | undefined>(resolve => {
    const video = document.createElement('video')
    const url = URL.createObjectURL(file)
    const timeout = window.setTimeout(() => finish(), 2500)
    function finish(image?: string) {
      window.clearTimeout(timeout)
      video.onloadeddata = null
      video.onerror = null
      video.removeAttribute('src')
      video.load()
      URL.revokeObjectURL(url)
      resolve(image)
    }
    video.muted = true
    video.playsInline = true
    video.preload = 'auto'
    video.onerror = () => finish()
    video.onloadeddata = () => {
      try {
        const canvas = document.createElement('canvas')
        const scale = 512 / Math.max(video.videoWidth, video.videoHeight)
        canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
        canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
        const context = canvas.getContext('2d')
        context?.drawImage(video, 0, 0, canvas.width, canvas.height)
        finish(context ? canvas.toDataURL('image/jpeg', 0.6) : undefined)
      } catch {
        finish()
      }
    }
    video.src = url
  })
}

export function evidenceKind(name: string): Evidence['kind'] | null {
  if (/\.(txt|md|srt|vtt)$/i.test(name)) return 'text'
  if (/\.(jpe?g|png|webp|heic|heif)$/i.test(name)) return 'photo'
  if (/\.(mov|mp4|m4v)$/i.test(name)) return 'video'
  if (/\.(m4a|mp3|wav|aac|aiff|flac|ogg)$/i.test(name)) return 'audio'
  return null
}

async function sourceText(file: File) {
  if (file.size <= 10000) return (await file.text()).slice(0, 10000)
  // Sample across long sources so the introduction does not dominate the available context.
  const chunks = await Promise.all([0, .25, .5, .75, 1].map(fraction => {
    const start = Math.floor((file.size - 1900) * fraction)
    return file.slice(start, start + 1900).text()
  }))
  return chunks.join('\n[… omitted …]\n')
}

export async function collectEvidence(
  campaignId: string, names: string[], language: string, progress: (message: string) => void,
  signal: AbortSignal,
) {
  const sources: Evidence[] = []
  const skipped: string[] = []
  const engine = new BrowserSession()
  const abort = () => engine.stop()
  signal.addEventListener('abort', abort, { once: true })
  try {
    for (const [index, name] of names.entries()) {
      signal.throwIfAborted()
      const label = name.slice(37)
      const kind = evidenceKind(name)
      if (!kind) { skipped.push(label); continue }
      progress(`Reading ${label} (${index + 1} of ${names.length})…`)
      try {
        const file = await downloadSource(campaignId, name)
        signal.throwIfAborted()
        const common = { id: String(index), name: label, kind }
        if (kind === 'text') {
          sources.push({ ...common, text: await sourceText(file) })
        } else if (kind === 'photo') {
          sources.push({ ...common, image: await jpegThumbnail(file) })
        } else {
          const status = (message: string) => progress(`${label} · ${message}`)
          const speech = kind === 'video'
            ? await engine.analyze([file], null, language, status)
            : await engine.analyzeAudio(file, language, status)
          const text = speech.cues.map(cue => `[${cue.start.toFixed(2)}–${cue.end.toFixed(2)}s] ${cue.text}`).join('\n')
          const image = kind === 'video' ? await videoThumbnail(file) : undefined
          sources.push({ ...common, text: text.slice(0, 10000), duration: speech.duration, image })
        }
      } catch (failure) {
        signal.throwIfAborted()
        skipped.push(label)
      }
    }
    return { sources, skipped }
  } finally {
    signal.removeEventListener('abort', abort)
    engine.stop()
  }
}

async function requestGeneration(campaignId: string, sources: Evidence[], signal: AbortSignal, mode: string) {
  const session = await cloud?.auth.getSession()
  const token = session?.data.session?.access_token
  if (!token) throw new Error('Sign in to generate posts.')
  const response = await fetch('/.netlify/functions/generate-campaign', {
    method: 'POST', signal,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ campaignId, sources, mode }),
  })
  const result = await response.json().catch(() => null)
  if (!response.ok || !result) {
    throw new Error(result?.error || 'Campaign generation is unavailable.')
  }
  return result
}

export async function generatePosts(campaignId: string, sources: Evidence[], signal: AbortSignal): Promise<{ idea: string; posts: GeneratedPost[] }> {
  const result = await requestGeneration(campaignId, sources, signal, 'posts')
  if (!Array.isArray(result.posts)) throw new Error('No campaign posts were returned.')
  return { idea: typeof result.idea === 'string' ? result.idea : '', posts: result.posts }
}

export async function summarizeSource(campaignId: string, objectName: string, language: string, progress: (message: string) => void) {
  const signal = AbortSignal.timeout(240000)
  const { sources } = await collectEvidence(campaignId, [objectName], language, progress, signal)
  const [source] = sources
  if (!source || (!source.text?.trim() && !source.image)) throw new Error('Could not read enough of this file to summarize it.')
  progress('Writing source summary…')
  const result = await requestGeneration(campaignId, sources, signal, 'summary')
  if (typeof result.summary !== 'string' || !result.summary.trim()) throw new Error('No source summary was returned.')
  const quotes: string[] = Array.isArray(result.quotes) ? result.quotes.filter((quote: unknown) => typeof quote === 'string') : []
  return { summary: result.summary as string, quotes }
}

export async function quoteCard(quote: string, attribution: string, image?: string, style = 'full') {
  const canvas = document.createElement('canvas')
  canvas.width = 1080
  canvas.height = 1350
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Could not create the quote visual.')
  const mat = style === 'mat'
  const editorial = style === 'editorial'
  context.fillStyle = mat ? '#f5eee0' : editorial ? '#24384c' : '#10281f'
  context.fillRect(0, 0, 1080, 1350)
  if (image) {
    const photo = new Image()
    photo.src = image
    await photo.decode()
    const region = mat ? { x: 85, y: 85, w: 910, h: 580 } : { x: 0, y: 0, w: 1080, h: 1350 }
    const scale = Math.max(region.w / photo.width, region.h / photo.height)
    const width = photo.width * scale
    const height = photo.height * scale
    context.save()
    context.beginPath()
    context.rect(region.x, region.y, region.w, region.h)
    context.clip()
    context.drawImage(photo, region.x + (region.w - width) / 2, region.y + (region.h - height) / 2, width, height)
    context.restore()
    const overlay = context.createLinearGradient(0, 0, 0, 1350)
    overlay.addColorStop(0, '#08191133')
    overlay.addColorStop(1, '#081911f5')
    if (!mat) { context.fillStyle = overlay; context.fillRect(0, 0, 1080, 1350) }
  }
  const size = mat ? (quote.length > 110 ? 48 : 65) : quote.length > 140 ? 57 : quote.length > 85 ? 69 : 83
  const lineHeight = size * 1.15
  context.font = editorial ? `bold ${size}px system-ui, sans-serif` : `italic ${size}px Georgia, serif`
  const lines: string[] = []
  let line = ''
  for (const word of `“${quote}”`.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word
    if (line && context.measureText(next).width > 860) { lines.push(line); line = word }
    else line = next
  }
  lines.push(line)
  context.fillStyle = mat ? '#192d26' : '#fff9e9'
  context.fillRect(110, 1080 - lines.length * lineHeight - 55, 96, 7)
  lines.forEach((value, index) => context.fillText(value, 110, 1080 - (lines.length - 1 - index) * lineHeight, 860))
  if (attribution) {
    context.font = '32px system-ui, sans-serif'
    context.fillText(attribution, 110, 1160, 860)
  }
  return canvas.toDataURL('image/png')
}
