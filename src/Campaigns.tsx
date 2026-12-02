import { useEffect, useState, type FormEvent } from 'react'
import Calendar from './Calendar'
import CampaignGeneration from './CampaignGeneration'
import type { CampaignReel } from './campaign-generation'
import {
  CHANNELS, calendarError, downloadSource, listCampaigns, listSources, saveCampaign, saveCampaignNotes, uploadSource,
  type Campaign, type CampaignFields,
} from './calendar-store'

const empty: CampaignFields = { name: '', description: '', goal: '', channels: [], notes: '' }

function BriefForm({ initial, save, cancel }: {
  initial: CampaignFields
  save: (fields: CampaignFields) => Promise<void>
  cancel: () => void
}) {
  const [fields, setFields] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const valid = fields.name.trim() && fields.channels.length > 0

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!valid || busy) return
    setBusy(true)
    setError('')
    try {
      const { name, description, goal, channels, notes } = fields
      await save({ name: name.trim(), description, goal, channels, notes })
    } catch (failure) {
      setError(calendarError(failure))
    } finally {
      setBusy(false)
    }
  }

  return <form className="surface stack" onSubmit={event => void submit(event)}>
    <fieldset className="stack" disabled={busy}>
      <legend>Campaign brief</legend>
      <label>Name<input required maxLength={120} value={fields.name}
        onChange={event => setFields({ ...fields, name: event.target.value })} /></label>
      <label>Description<textarea rows={3} maxLength={10000} value={fields.description}
        onChange={event => setFields({ ...fields, description: event.target.value })} /></label>
      <label>Goal<textarea rows={2} maxLength={2000} value={fields.goal}
        onChange={event => setFields({ ...fields, goal: event.target.value })} /></label>
      <fieldset><legend>Channels</legend>
        <div className="campaign-channels">{CHANNELS.map(channel => <label className="check" key={channel}>
          <input type="checkbox" checked={fields.channels.includes(channel)}
            onChange={event => setFields({ ...fields, channels: event.target.checked
              ? [...fields.channels, channel] : fields.channels.filter(value => value !== channel) })} />{channel}
        </label>)}</div>
      </fieldset>
      <div className="actions">
        <button type="submit" className="primary" disabled={!valid}>{busy ? 'Saving…' : 'Save campaign'}</button>
        <button type="button" onClick={cancel}>Cancel</button>
      </div>
    </fieldset>
    {error && <p role="alert">{error}</p>}
  </form>
}

function Materials({ workspaceId, campaign, saveNotes, editReel, onDraftSaved }: {
  workspaceId: string
  campaign: Campaign
  saveNotes: (notes: string) => Promise<void>
  editReel: (files?: File[], cut?: CampaignReel) => void
  onDraftSaved: () => void
}) {
  const [notes, setNotes] = useState(campaign.notes)
  const [files, setFiles] = useState<string[]>([])
  const [selected, setSelected] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let current = true
    void listSources(campaign.id).then(
      result => { if (current) setFiles(result.map(file => file.name)) },
      failure => { if (current) setError(calendarError(failure)) },
    )
    return () => { current = false }
  }, [campaign.id])

  async function run(task: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setMessage('')
    setError('')
    try { await task() }
    catch (failure) { setError(calendarError(failure)) }
    finally { setBusy(false) }
  }

  async function add(incoming: File[]) {
    let saved = 0
    const problems: string[] = []
    for (const file of incoming) {
      try { await uploadSource(campaign.id, file); saved += 1 }
      catch (failure) { problems.push(calendarError(failure)) }
    }
    setFiles((await listSources(campaign.id)).map(file => file.name))
    if (saved) setMessage(`${saved} file${saved === 1 ? '' : 's'} added.`)
    if (problems.length) setError(problems.join(' '))
  }

  return <>
  <section className="surface stack" onDragOver={event => event.preventDefault()} onDrop={event => {
    event.preventDefault()
    const incoming = Array.from(event.dataTransfer.files)
    if (incoming.length) void run(() => add(incoming))
  }}>
    <h2>Source material</h2>
    <p>Drop in photos, notes, audio, or raw clips. Files you add are uploaded to this private campaign. Up to 50 MB per file.</p>
    <label>Paste notes or transcripts<textarea rows={5} maxLength={50000} value={notes}
      onChange={event => setNotes(event.target.value)} /></label>
    <div className="actions">
      <button disabled={busy || notes === campaign.notes} onClick={() => void run(async () => {
        await saveNotes(notes)
        setMessage('Notes saved.')
      })}>Save notes</button>
      <label className="campaign-file-picker">Add files<input type="file" multiple
        accept="image/*,video/*,audio/*,.txt,.md,.pdf,.docx,.srt,.vtt" disabled={busy} onChange={event => {
          const incoming = Array.from(event.target.files ?? [])
          event.target.value = ''
          if (incoming.length) void run(() => add(incoming))
        }} /></label>
    </div>
    {files.length > 0 && <ul className="campaign-source-list">{files.map(name => <li key={name}>
      {/\.(mov|mp4|m4v)$/i.test(name) ? <label className="check">
        <input type="checkbox" checked={selected.includes(name)} disabled={busy}
          onChange={event => setSelected(event.target.checked ? [...selected, name] : selected.filter(item => item !== name))} />
        {name.slice(37)}
      </label> : name.slice(37)}
      <button type="button" disabled={busy} onClick={() => void run(async () => {
        const file = await downloadSource(campaign.id, name)
        const url = URL.createObjectURL(file)
        const link = document.createElement('a')
        link.href = url
        link.download = file.name
        link.click()
        window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      })}>Download</button>
    </li>)}</ul>}
    <div className="actions">
      <button disabled={busy} onClick={() => {
        if (!selected.length) { editReel(); return }
        void run(async () => {
          const clips: File[] = []
          for (const name of selected) clips.push(await downloadSource(campaign.id, name))
          editReel(clips)
        })
      }}>{selected.length ? 'Edit selected clips' : 'Open reel editor'}</button>
    </div>
    {busy && <p role="status">Working…</p>}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{error}</p>}
  </section>
  <CampaignGeneration workspaceId={workspaceId} campaign={campaign} files={files} sourceBusy={busy} onSaved={onDraftSaved} onEditReel={editReel} />
  </>
}

export default function Campaigns({ workspaceId, campaignId, onSelect, onEditReel, refresh }: {
  workspaceId: string
  campaignId: string | null
  refresh: number
  onSelect: (id: string | null) => void
  onEditReel: (campaign: Campaign, files?: File[], cut?: CampaignReel) => void
}) {
  const [campaigns, setCampaigns] = useState<Campaign[] | null>(null)
  const [form, setForm] = useState<'new' | 'edit' | null>(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [draftVersion, setDraftVersion] = useState(0)
  const current = campaigns?.find(campaign => campaign.id === campaignId)

  useEffect(() => {
    let active = true
    void listCampaigns(workspaceId).then(
      result => { if (active) setCampaigns(result) },
      failure => { if (active) setError(calendarError(failure)) },
    )
    return () => { active = false }
  }, [workspaceId, attempt])

  async function persist(fields: CampaignFields, id?: string) {
    const saved = await saveCampaign(workspaceId, fields, id)
    setCampaigns(list => id ? (list ?? []).map(item => item.id === id ? saved : item) : [saved, ...(list ?? [])])
    return saved
  }

  if (error) return <section className="stack">
    <h1>Campaigns</h1><p role="alert">{error}</p>
    <button onClick={() => { setError(''); setAttempt(attempt + 1) }}>Retry</button>
  </section>

  if (!campaigns) return <p role="status">Loading campaigns…</p>

  if (form) return <section className="stack">
    <h1>{form === 'new' ? 'New campaign' : 'Edit campaign'}</h1>
    <BriefForm initial={form === 'edit' && current ? current : empty} save={async fields => {
      const saved = await persist(fields, form === 'edit' ? current?.id : undefined)
      onSelect(saved.id)
      setForm(null)
    }} cancel={() => setForm(null)} />
  </section>

  if (current) return <section className="stack">
    <div className="actions"><button onClick={() => onSelect(null)}>All campaigns</button>
      <button onClick={() => setForm('edit')}>Edit brief</button></div>
    <div className="stack">
      <h1>{current.name}</h1>
      {current.description && <p>{current.description}</p>}
      {current.goal && <p><strong>Goal</strong> {current.goal}</p>}
      <p>{current.channels.join(' · ')}</p>
    </div>
    <Materials key={current.id} workspaceId={workspaceId} campaign={current}
      onDraftSaved={() => setDraftVersion(value => value + 1)} saveNotes={async notes => {
      await saveCampaignNotes(workspaceId, current.id, notes)
      setCampaigns(list => (list ?? []).map(item => item.id === current.id ? { ...item, notes } : item))
    }} editReel={(files, cut) => onEditReel(current, files, cut)} />
    <Calendar key={current.id} workspaceId={workspaceId} campaignId={current.id} channels={current.channels} refresh={draftVersion + refresh} />
  </section>

  return <section className="stack">
    <div className="section-heading campaign-heading">
      <h1>Campaigns</h1>
      <button className="primary" onClick={() => setForm('new')}>New campaign</button>
    </div>
    {!campaigns.length && <p>Set a goal, choose your channels, and collect the material for your first campaign.</p>}
    <div className="campaign-grid">
      {campaigns.map(campaign => <article className="surface stack" key={campaign.id}>
        <h2>{campaign.name}</h2>
        {(campaign.goal || campaign.description) && <p>{campaign.goal || campaign.description}</p>}
        <p>{campaign.channels.join(' · ')}</p>
        <button onClick={() => onSelect(campaign.id)} aria-label={`Open ${campaign.name}`}>Open campaign</button>
      </article>)}
    </div>
  </section>
}
