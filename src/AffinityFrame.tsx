import { useEffect, useState } from 'react'
import { defaultFrame, framePrefix, headlineFonts, inspectFrame, readFrame, renderAffinityCard, type Frame } from './affinity-frame'
import { calendarError, downloadSource, uploadCampaignArtwork } from './calendar-store'
import { jpegThumbnail } from './campaign-generation'

export default function AffinityFrame({ campaignId, savedFrame, photos, onSave }: {
  campaignId: string; savedFrame?: string; photos: string[]; onSave: (value: string) => Promise<void>
}) {
  const [frame, setFrame] = useState(() => readFrame(savedFrame) ?? defaultFrame)
  const [asset, setAsset] = useState<File | null>(null)
  const [sample, setSample] = useState('')
  const [quote, setQuote] = useState('The best insights came from seeing it firsthand.')
  const [preview, setPreview] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const draft = { ...frame, asset: frame.asset || `${framePrefix}00000000.png` }
  const valid = !!readFrame(JSON.stringify(draft))

  useEffect(() => {
    let active = true
    if ((!asset && !frame.asset) || !valid) return
    const overlay = asset ? Promise.resolve(asset) : downloadSource(campaignId, frame.asset)
    const image = sample ? downloadSource(campaignId, sample).then(jpegThumbnail) : Promise.resolve(undefined)
    void Promise.all([overlay, image]).then(([png, photo]) => renderAffinityCard(frame, png, quote, '', photo)).then(
      result => { if (active) setPreview(result) },
      failure => { if (active) setMessage(calendarError(failure)) },
    )
    return () => { active = false }
  }, [asset, campaignId, frame, quote, sample, valid])

  return <details className="surface stack">
    <summary>Import Affinity Frame</summary>
    <p>Export a transparent 1080 × 1350 PNG. Leave the photo window transparent and keep the quote area free of text.</p>
    <label>PNG frame<input type="file" accept="image/png,.png" disabled={busy} onChange={event => {
      const file = event.target.files?.[0]
      event.target.value = ''
      if (!file) return
      setMessage('')
      void inspectFrame(file).then(() => { setAsset(file); setFrame(current => ({ ...current, asset: `${framePrefix}${crypto.randomUUID()}.png` })) },
        failure => setMessage(calendarError(failure)))
    }} /></label>
    {(asset || frame.asset) && <>
      <div className="calendar-fields">
        {(['photo', 'quote'] as const).map(box => <fieldset key={box}>
          <legend>{box === 'photo' ? 'Photo window (%)' : 'Quote area (%)'}</legend>
          {['Left', 'Top', 'Width', 'Height'].map((label, index) => <label key={label}>{label}
            <input type="number" min={0} max={100} value={frame[box][index]} onChange={event => {
              const next = Number(event.target.value)
              setFrame(current => ({ ...current, [box]: current[box].map((n, i) => i === index ? next : n) }))
            }} />
          </label>)}
        </fieldset>)}
      </div>
      <div className="calendar-fields">
        <label>Headline font<select value={frame.font} onChange={event => setFrame({ ...frame, font: event.target.value as Frame['font'] })}>
          {Object.entries(headlineFonts).map(([id, font]) => <option key={id} value={id}>{font.label}</option>)}
        </select></label>
        <label>Text color<input type="color" value={frame.color} onChange={event => setFrame({ ...frame, color: event.target.value })} /></label>
        <label>Preview photo<select value={sample} onChange={event => setSample(event.target.value)}>
          <option value="">No photo</option>{photos.map(name => <option key={name} value={name}>{name.slice(37)}</option>)}
        </select></label>
        <label>Preview quote<input value={quote} maxLength={220} onChange={event => setQuote(event.target.value)} /></label>
      </div>
      <div className="actions">
        <label className="check"><input type="checkbox" checked={frame.uppercase ?? false}
          onChange={event => setFrame({ ...frame, uppercase: event.target.checked })} /> All caps</label>
        <label className="check"><input type="checkbox" checked={frame.italic ?? false}
          onChange={event => setFrame({ ...frame, italic: event.target.checked })} /> Italic</label>
      </div>
      {!valid && <p>Keep both areas within the canvas. Width and height must each be at least 5%.</p>}
      {valid && preview && <img className="generated-visual" src={preview} alt="Campaign frame preview" />}
      <div className="actions">
        <button className="primary" disabled={!valid || busy} onClick={() => {
          setBusy(true)
          setMessage('')
          void (async () => {
            if (asset) await uploadCampaignArtwork(campaignId, frame.asset, asset)
            await onSave(JSON.stringify(frame))
            setAsset(null)
            setMessage('Campaign frame saved.')
          })().catch(failure => setMessage(calendarError(failure))).finally(() => setBusy(false))
        }}>Save campaign frame</button>
        {savedFrame && <button disabled={busy} onClick={() => {
          setBusy(true)
          void onSave('').then(() => { setFrame(defaultFrame); setAsset(null); setPreview(''); setMessage('Built-in style restored.') },
            failure => setMessage(calendarError(failure))).finally(() => setBusy(false))
        }}>Use built-in style</button>}
      </div>
    </>}
    {message && <p role="status">{message}</p>}
  </details>
}
