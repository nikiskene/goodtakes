import { useEffect, useState, type FormEvent } from 'react'
import { calendarError, listDrafts, openClip, updateDraft, type CalendarDraft, type DraftFields } from './calendar-store'

function DraftCard({ draft, onSave }: {
  draft: CalendarDraft
  onSave: (fields: DraftFields) => Promise<void>
}) {
  const [title, setTitle] = useState(draft.title)
  const [copy, setCopy] = useState(draft.post_copy)
  const [destination, setDestination] = useState(draft.destination)
  const [date, setDate] = useState(draft.planned_date ?? '')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [clipUrl, setClipUrl] = useState('')

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!title.trim() || busy) return
    setBusy(true)
    setMessage('')
    try {
      await onSave({ title: title.trim(), post_copy: copy, destination: destination.trim(), planned_date: date || null })
      setMessage('Draft saved.')
    } catch (error) {
      setMessage(calendarError(error))
    } finally {
      setBusy(false)
    }
  }

  return <article className="surface stack">
    <form className="stack" onSubmit={event => void save(event)}>
      <label>Title<input required maxLength={160} value={title} onChange={event => setTitle(event.target.value)} /></label>
      <div className="calendar-fields">
        <label>Destination<input placeholder="e.g. Tours Instagram" maxLength={120} value={destination}
          onChange={event => setDestination(event.target.value)} /></label>
        <label>Planned date<input type="date" value={date} onChange={event => setDate(event.target.value)} /></label>
      </div>
      <label>Post copy<textarea rows={4} maxLength={50000} value={copy} onChange={event => setCopy(event.target.value)} /></label>
      <div className="actions">
        <button className="primary" type="submit" disabled={busy || !title.trim()}>{busy ? 'Saving…' : 'Save draft'}</button>
        <button type="button" onClick={() => {
          void openClip(draft.media_path).then(setClipUrl, error => setMessage(calendarError(error)))
        }}>{clipUrl ? 'Refresh clip' : 'Load clip'}</button>
      </div>
    </form>
    {message && <p role="status">{message}</p>}
    {clipUrl && <video className="web-export-preview" controls playsInline preload="metadata" src={clipUrl} />}
    {draft.captions && <details>
      <summary>Video captions</summary>
      <textarea aria-label="Video captions" rows={6} readOnly value={draft.captions} />
    </details>}
  </article>
}

export default function Calendar({ workspaceId }: { workspaceId: string }) {
  const [drafts, setDrafts] = useState<CalendarDraft[] | null>(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let current = true
    void listDrafts(workspaceId).then(
      result => { if (current) setDrafts(result) },
      failure => { if (current) setError(calendarError(failure)) },
    )
    return () => { current = false }
  }, [workspaceId, attempt])

  const ordered = drafts?.slice().sort((a, b) => (a.planned_date ?? '').localeCompare(b.planned_date ?? ''))

  return <section className="stack">
    <h1>Calendar</h1>
    <p>Planned dates are for your calendar. Publish or schedule the finished post in its destination.</p>
    {error ? <div className="notice error" role="alert">
      <span>{error}</span><button onClick={() => { setError(''); setAttempt(attempt + 1) }}>Retry</button>
    </div> : ordered === undefined ? <p role="status">Loading drafts…</p> : ordered.length === 0
      ? <p>Export a reel in the editor and select Send to Calendar to create your first draft.</p>
      : ordered.map(draft => <DraftCard key={draft.id} draft={draft} onSave={async fields => {
        await updateDraft(draft.id, fields)
        setDrafts(current => current?.map(item => item.id === draft.id ? { ...item, ...fields } : item) ?? null)
      }} />)}
  </section>
}
