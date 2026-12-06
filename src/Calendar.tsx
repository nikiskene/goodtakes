import { useEffect, useId, useState, type FormEvent } from 'react'
import { calendarError, createCampaignDraft, listDrafts, openClip, updateDraft, type CalendarDraft, type DraftFields } from './calendar-store'

function DraftCard({ draft, channels, onSave }: {
  draft: CalendarDraft
  channels?: string[]
  onSave: (fields: DraftFields) => Promise<void>
}) {
  const [title, setTitle] = useState(draft.title)
  const [copy, setCopy] = useState(draft.post_copy)
  const [destination, setDestination] = useState(draft.destination)
  const [date, setDate] = useState(draft.planned_date ?? '')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [clipUrl, setClipUrl] = useState('')
  const destinationsId = useId()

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
        <label>Destination<input placeholder="e.g. Tours Instagram" list={channels?.length ? destinationsId : undefined} maxLength={120} value={destination}
          onChange={event => setDestination(event.target.value)} /></label>
        {channels?.length ? <datalist id={destinationsId}>{channels.map(channel =>
          <option value={channel} key={channel} />)}</datalist> : null}
        <label>Planned date<input type="date" value={date} onChange={event => setDate(event.target.value)} /></label>
      </div>
      <label>Post copy<textarea rows={4} maxLength={50000} value={copy} onChange={event => setCopy(event.target.value)} /></label>
      <div className="actions">
        <button className="primary" type="submit" disabled={busy || !title.trim()}>{busy ? 'Saving…' : 'Save draft'}</button>
        <button type="button" disabled={!copy.trim()} onClick={() => {
          void navigator.clipboard.writeText(copy).then(
            () => setMessage('Post copy copied.'),
            () => setMessage('Could not copy the post. Select the text to copy it.'),
          )
        }}>Copy post</button>
        {draft.has_video && <button type="button" onClick={() => {
          void openClip(draft.media_path).then(setClipUrl, error => setMessage(calendarError(error)))
        }}>{clipUrl ? 'Refresh clip' : 'Load clip'}</button>}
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

export default function Calendar({ workspaceId, campaignId, channels, refresh = 0 }: { workspaceId: string; campaignId?: string; channels?: string[]; refresh?: number }) {
  const [drafts, setDrafts] = useState<CalendarDraft[] | null>(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState('')
  const [draftId, setDraftId] = useState<string | null>(null)

  useEffect(() => {
    let current = true
    void listDrafts(workspaceId, campaignId).then(
      result => { if (current) setDrafts(result) },
      failure => { if (current) setError(calendarError(failure)) },
    )
    return () => { current = false }
  }, [workspaceId, campaignId, attempt, refresh])

  const ordered = drafts?.slice().sort((a, b) => (a.planned_date ?? '').localeCompare(b.planned_date ?? ''))

  return <section className="stack" id={campaignId ? 'campaign-posts' : undefined}>
    {campaignId ? <div className="section-heading campaign-heading"><h2>Campaign posts</h2>
      <button className="primary" disabled={creating || drafts === null} onClick={() => {
        const id = draftId ?? crypto.randomUUID()
        setDraftId(id)
        setCreateError('')
        setCreating(true)
        void createCampaignDraft(workspaceId, campaignId, id).then(
          () => { setDraftId(null); setAttempt(value => value + 1) },
          failure => setCreateError(calendarError(failure)),
        ).finally(() => setCreating(false))
      }}>{creating ? 'Adding…' : 'New post'}</button>
    </div> : <h1>Calendar</h1>}
    {createError && <p role="alert">{createError}</p>}
    <p>Planned dates are for your calendar. Publish or schedule the finished post in its destination.</p>
    {error ? <div className="notice error" role="alert">
      <span>{error}</span><button onClick={() => { setError(''); setAttempt(attempt + 1) }}>Retry</button>
    </div> : ordered === undefined ? <p role="status">Loading drafts…</p> : ordered.length === 0
      ? <p>{campaignId ? 'Start a post draft or add a finished reel to this campaign.' : 'No posts on your calendar yet.'}</p>
      : ordered.map(draft => <DraftCard key={draft.id} draft={draft} channels={channels} onSave={async fields => {
        await updateDraft(draft.id, fields)
        setDrafts(current => current?.map(item => item.id === draft.id ? { ...item, ...fields } : item) ?? null)
      }} />)}
  </section>
}
