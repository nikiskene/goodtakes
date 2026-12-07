import '@fontsource/dm-sans/latin-600.css'
import '@fontsource/dm-sans/latin-600-italic.css'
import '@fontsource/dm-sans/latin-ext-600.css'
import '@fontsource/dm-sans/latin-ext-600-italic.css'
import '@fontsource/playfair-display/latin-600.css'
import '@fontsource/playfair-display/latin-600-italic.css'
import '@fontsource/playfair-display/latin-ext-600.css'
import '@fontsource/playfair-display/latin-ext-600-italic.css'
import '@fontsource/archivo/latin-600.css'
import '@fontsource/archivo/latin-600-italic.css'
import '@fontsource/archivo/latin-ext-600.css'
import '@fontsource/archivo/latin-ext-600-italic.css'
import '@fontsource/crimson-text/latin-600.css'
import '@fontsource/crimson-text/latin-600-italic.css'
import '@fontsource/crimson-text/latin-ext-600.css'
import '@fontsource/crimson-text/latin-ext-600-italic.css'

export const headlineFonts = {
  serif: { label: 'Georgia', family: 'Georgia, serif', web: false },
  'sans-serif': { label: 'System sans', family: 'system-ui, sans-serif', web: false },
  playfair: { label: 'Playfair Display', family: '"Playfair Display", Georgia, serif', web: true },
  crimson: { label: 'Crimson Text', family: '"Crimson Text", Georgia, serif', web: true },
  'dm-sans': { label: 'DM Sans', family: '"DM Sans", sans-serif', web: true },
  archivo: { label: 'Archivo', family: 'Archivo, sans-serif', web: true },
} as const

export type Frame = {
  asset: string
  photo: number[]
  quote: number[]
  color: string
  font: keyof typeof headlineFonts
  uppercase?: boolean
  italic?: boolean
}

export const framePrefix = 'goodtake-frame-'
export const defaultFrame: Frame = {
  asset: '', photo: [8, 7, 84, 48], quote: [8, 60, 84, 32], color: '#192d26', font: 'serif',
}

export function readFrame(value?: string): Frame | undefined {
  try {
    const frame = JSON.parse(value ?? '') as Frame
    if (!frame.asset?.startsWith(framePrefix) || !/^goodtake-frame-[a-f0-9-]+\.png$/.test(frame.asset)
      || !/^#[a-f0-9]{6}$/i.test(frame.color) || !Object.hasOwn(headlineFonts, frame.font)
      || (frame.uppercase !== undefined && typeof frame.uppercase !== 'boolean')
      || (frame.italic !== undefined && typeof frame.italic !== 'boolean')) return
    const valid = (box: number[]) => Array.isArray(box) && box.length === 4
      && box.every(n => Number.isInteger(n) && n >= 0 && n <= 100)
      && box[2] >= 5 && box[3] >= 5 && box[0] + box[2] <= 100 && box[1] + box[3] <= 100
    if (valid(frame.photo) && valid(frame.quote)) return frame
  } catch {
    return
  }
}

async function decode(url: string) {
  const image = new Image()
  image.src = url
  await image.decode()
  return image
}

export async function inspectFrame(file: File) {
  const signature = new Uint8Array(await file.slice(0, 8).arrayBuffer())
  if (file.size > 10 * 1024 * 1024 || signature.join(',') !== '137,80,78,71,13,10,26,10') {
    throw new Error('Choose a PNG frame up to 10 MB.')
  }
  const url = URL.createObjectURL(file)
  try {
    const image = await decode(url)
    if (image.width !== 1080 || image.height !== 1350) throw new Error('Export the frame at 1080 × 1350 pixels.')
  } finally { URL.revokeObjectURL(url) }
}

export async function renderAffinityCard(frame: Frame, overlay: Blob, quote: string, attribution: string, photo?: string) {
  const canvas = document.createElement('canvas')
  canvas.width = 1080
  canvas.height = 1350
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Could not render the frame.')
  const [x, y, w, h] = frame.photo.map((n, i) => n * (i % 2 ? 13.5 : 10.8))
  context.fillStyle = '#f4eee2'
  context.fillRect(0, 0, canvas.width, canvas.height)
  if (photo) {
    const image = await decode(photo)
    const scale = Math.max(w / image.width, h / image.height)
    context.save()
    context.beginPath()
    context.rect(x, y, w, h)
    context.clip()
    context.drawImage(image, x + (w - image.width * scale) / 2, y + (h - image.height * scale) / 2,
      image.width * scale, image.height * scale)
    context.restore()
  }
  const url = URL.createObjectURL(overlay)
  try { context.drawImage(await decode(url), 0, 0, canvas.width, canvas.height) }
  finally { URL.revokeObjectURL(url) }
  const [left, top, width, height] = frame.quote.map((n, i) => n * (i % 2 ? 13.5 : 10.8))
  const words = `“${frame.uppercase ? quote.toUpperCase() : quote}”`.split(/\s+/)
  let lines: string[] = []
  const font = headlineFonts[frame.font]
  const headline = (size: number) => `${frame.italic ? 'italic ' : ''}600 ${size}px ${font.family}`
  if (font.web) await document.fonts.load(headline(84), words.join(' '))
  let fontSize = 84
  for (; fontSize > 12; fontSize -= 2) {
    context.font = headline(fontSize)
    lines = []
    let line = ''
    for (const word of words) {
      const next = line ? `${line} ${word}` : word
      if (line && context.measureText(next).width > width) { lines.push(line); line = word }
      else line = next
    }
    lines.push(line)
    if ((lines.length + (attribution ? 1 : 0)) * fontSize * 1.18 <= height) break
  }
  context.fillStyle = frame.color
  context.textBaseline = 'top'
  context.save()
  context.beginPath()
  context.rect(left, top, width, height)
  context.clip()
  lines.forEach((line, i) => context.fillText(line, left, top + i * fontSize * 1.18, width))
  if (attribution) {
    context.font = `${Math.min(32, fontSize * .7)}px system-ui, sans-serif`
    context.fillText(attribution, left, top + lines.length * fontSize * 1.18, width)
  }
  context.restore()
  return canvas.toDataURL('image/png')
}
