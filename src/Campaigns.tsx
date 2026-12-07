import SourcePhotoPreview from './SourcePhotoPreview'
import AffinityFrame from './AffinityFrame'
import { framePrefix } from './affinity-frame'
import { useEffect, useState, type FormEvent } from 'react'
import Calendar from './Calendar'
import CampaignGeneration from './CampaignGeneration'
import { evidenceKind, summarizeSource, type CampaignReel } from './campaign-generation'
import {
  CHANNELS, calendarError, downloadSource, listCampaigns, listSources, listSourceReviews, saveCampaign, saveCampaignNotes, saveSourceReview, uploadSource,
  type Campaign, type CampaignFields, type SourceReview,
} from './calendar-store'

const sections = { material: 'Material', creatives: 'Creatives', posts: 'Posts', distribution: 'Distribution' } as const
type Section = keyof typeof sections

const empty: CampaignFields = { name: '', description: '', goal: '', channels: [], notes: '', strategy: {} }

const questions = [
  ['audience', 'Who are we speaking to?'],
  ['offer', 'What are we offering?'],
  ['difference', 'Why should they choose us?'],
  ['know', 'What should they know?'],
  ['think', 'What should they think?'],
  ['feel', 'What should they feel?'],
  ['do', 'What should they do next?'],
  ['objections', 'What might hold them back?'],
  ['proof', 'What evidence, testimonials, or examples can we use?'],
  ['timing', 'Why act now? Include any real deadline.'],
] as const

function emptyReview(name: string): SourceReview {
  return { object_name: name, location: '', speaker: '', relevance: 'unreviewed', summary: '', quotes: [] }
}

function SourceReviewForm({ campaignId, initial, save }: {
  campaignId: string; initial: SourceReview; save: (review: SourceReview) => Promise<void>
}) {
  const [review, setReview] = useState(initial)
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [language, setLanguage] = useState('english')
  const kind = evidenceKind(initial.object_name)
  return <details className="workbench-source">
    <summary>{initial.relevance === 'unreviewed' ? 'Review source' : initial.relevance === 'include' ? 'Included' : 'Excluded'}</summary>
    <div className="stack">
      <div className="calendar-fields">
        <label>Location<input maxLength={160} value={review.location} onChange={event => setReview({ ...review, location: event.target.value })} /></label>
        <label>Speaker<input maxLength={160} value={review.speaker} onChange={event => setReview({ ...review, speaker: event.target.value })} /></label>
      </div>
      <label>Source summary<textarea rows={2} maxLength={2000} value={review.summary} onChange={event => setReview({ ...review, summary: event.target.value })} /></label>
      {review.quotes?.length > 0 && <div>
        <h3>Key quotes</h3>
        <ul>{review.quotes.map(quote => <li key={quote}><blockquote>{quote}</blockquote></li>)}</ul>
        <p>Saved quotes are available to the generator as ideas for posts and quote cards.</p>
      </div>}
      <label>Campaign relevance<select value={review.relevance} onChange={event => setReview({ ...review, relevance: event.target.value as SourceReview['relevance'] })}>
        <option value="unreviewed">Needs review</option><option value="include">Include</option><option value="exclude">Exclude</option>
      </select></label>
      {kind && <>
        {(kind === 'video' || kind === 'audio') && <label>Recording language<select disabled={busy} value={language}
          onChange={event => setLanguage(event.target.value)}>
          <option value="english">English</option><option value="german">German</option>
          <option value="spanish">Spanish</option><option value="french">French</option><option value="chinese">Chinese</option>
        </select></label>}
        <button disabled={busy} onClick={() => {
          setBusy(true)
          setStatus('Reading source…')
          void summarizeSource(campaignId, initial.object_name, language, setStatus).then(result => {
            setReview(current => ({ ...current, ...result }))
            setStatus('Summary and quotes ready. Select Save review to keep them.')
          }, failure => setStatus(calendarError(failure))).finally(() => setBusy(false))
        }}>Generate source summary</button>
      </>}
      <button disabled={busy} onClick={() => {
        setBusy(true)
        setStatus('')
        void save(review).then(() => setStatus('Review saved.'), error => setStatus(calendarError(error)))
          .finally(() => setBusy(false))
      }}>Save review</button>
      {status && <p role="status">{status}</p>}
    </div>
  </details>
}

const handoffs: Record<string, { url: string; label: string }> = {
  LinkedIn: { url: 'https://www.linkedin.com/feed/', label: 'Open LinkedIn' },
  Instagram: { url: 'https://business.facebook.com/', label: 'Open Meta Business Suite' },
  Facebook: { url: 'https://business.facebook.com/', label: 'Open Meta Business Suite' },
  Substack: { url: 'https://substack.com/publish', label: 'Open Substack' },
  YouTube: { url: 'https://studio.youtube.com/', label: 'Open YouTube Studio' },
}

function Distribution({ campaign }: { campaign: Campaign }) {
  return <section id="campaign-distribution" className="surface stack">
    <h2>Distribution</h2>
    <p>Copy approved posts from the campaign calendar, then schedule them in your publishing tools.</p>
    <ul className="workbench-distribution">
      {campaign.channels.map(channel => {
        const route = channel === 'WhatsApp'
          ? campaign.strategy.whatsappMode === 'messages'
            ? { url: 'https://business.facebook.com/wa/manage/', label: 'Open WhatsApp Manager' }
            : { url: 'https://adsmanager.facebook.com/', label: 'Open Ads Manager' }
          : handoffs[channel]
        return <li key={channel}><strong>{channel}</strong>
          {route ? <a href={route.url} target="_blank" rel="noreferrer">{route.label} ↗</a>
            : <span>{channel === 'Newsletter' ? 'Copy to your email platform' : 'Manual handoff'}</span>}</li>
      })}
    </ul>
  </section>
}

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
      const { name, description, goal, channels, notes, strategy } = fields
      await save({ name: name.trim(), description, goal, channels, notes, strategy })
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
      <div className="calendar-fields">{questions.map(([key, prompt]) => <label key={key}>{prompt}
        <textarea rows={2} maxLength={750} value={fields.strategy[key] ?? ''}
          onChange={event => setFields({ ...fields, strategy: { ...fields.strategy, [key]: event.target.value } })} />
      </label>)}</div>
      <label>Campaign visual style<select value={fields.strategy.visualStyle ?? 'mat'} onChange={event =>
        setFields({ ...fields, strategy: { ...fields.strategy, visualStyle: event.target.value } })}>
        <option value="mat">Gallery mat</option><option value="editorial">Editorial</option><option value="full">Full bleed</option>
      </select></label>
      <fieldset><legend>Channels</legend>
        <div className="campaign-channels">{CHANNELS.map(channel => <label className="check" key={channel}>
          <input type="checkbox" checked={fields.channels.includes(channel)}
            onChange={event => setFields({ ...fields, channels: event.target.checked
              ? [...fields.channels, channel] : fields.channels.filter(value => value !== channel) })} />{channel}
        </label>)}</div>
      </fieldset>
      {fields.channels.includes('WhatsApp') && <label>WhatsApp delivery<select value={fields.strategy.whatsappMode ?? 'ads'}
        onChange={event => setFields({ ...fields, strategy: { ...fields.strategy, whatsappMode: event.target.value } })}>
        <option value="ads">Click-to-WhatsApp ads</option><option value="messages">Opt-in marketing messages</option>
      </select></label>}
      <div className="actions">
        <button type="submit" className="primary" disabled={!valid}>{busy ? 'Saving…' : 'Save campaign'}</button>
        <button type="button" onClick={cancel}>Cancel</button>
      </div>
    </fieldset>
    {error && <p role="alert">{error}</p>}
  </form>
}

function Materials({ workspaceId, campaign, saveNotes, editReel, onDraftSaved, saveFrame }: {
  workspaceId: string
  campaign: Campaign
  saveNotes: (notes: string) => Promise<void>
  editReel: (files?: File[], cut?: CampaignReel) => void
  onDraftSaved: () => void
  saveFrame: (value: string) => Promise<void>
}) {
  const [notes, setNotes] = useState(campaign.notes)
  const [files, setFiles] = useState<string[]>([])
  const [reviews, setReviews] = useState<SourceReview[]>([])
  const [selected, setSelected] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let current = true
    void Promise.all([listSources(campaign.id), listSourceReviews(campaign.id)]).then(
      ([result, savedReviews]) => {
        if (current) { setFiles(result.map(file => file.name).filter(name => !name.startsWith(framePrefix))); setReviews(savedReviews) }
      },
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

  async function storeReview(review: SourceReview) {
    await saveSourceReview(campaign.id, review)
    setReviews(current => [...current.filter(item => item.object_name !== review.object_name), review])
  }

  async function add(incoming: File[]) {
    let saved = 0
    const problems: string[] = []
    for (const file of incoming) {
      try {
        await uploadSource(campaign.id, file)
        saved += 1
      }
      catch (failure) { problems.push(calendarError(failure)) }
    }
    setFiles((await listSources(campaign.id)).map(file => file.name).filter(name => !name.startsWith(framePrefix)))
    if (saved) setMessage(`${saved} file${saved === 1 ? '' : 's'} added.`)
    if (problems.length) setError(problems.join(' '))
  }

  return <>
  <section id="campaign-material" className="surface stack" onDragOver={event => event.preventDefault()} onDrop={event => {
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
      {evidenceKind(name) === 'photo' && <SourcePhotoPreview campaignId={campaign.id} name={name} />}
      <SourceReviewForm campaignId={campaign.id} initial={reviews.find(review => review.object_name === name) ?? emptyReview(name)} save={storeReview} />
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
  <div className="workbench-frame"><AffinityFrame campaignId={campaign.id} savedFrame={campaign.strategy.affinityFrame}
    photos={files.filter(name => evidenceKind(name) === 'photo')} onSave={saveFrame} /></div>
  <CampaignGeneration workspaceId={workspaceId} campaign={campaign} files={files} reviews={reviews} sourceBusy={busy} onSaved={onDraftSaved} onEditReel={editReel} />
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
  const [mobileView, setMobileView] = useState<{ campaignId: string; section: Section } | null>(null)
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

  if (current) {
    const section = mobileView?.campaignId === current.id ? mobileView.section : 'material'
    return <section className="stack workbench" data-mobile-section={section}>
    <div className="actions"><button onClick={() => onSelect(null)}>All campaigns</button>
      <button onClick={() => setForm('edit')}>Edit brief</button></div>
    <div className="stack workbench-header">
      <p className="eyebrow">Campaign workspace</p>
      <h1>{current.name}</h1>
      {current.description && <p>{current.description}</p>}
      {current.goal && <p><strong>Goal</strong> {current.goal}</p>}
      <p>{current.channels.join(' · ')}</p>
    </div>
    <nav className="workbench-nav" aria-label="Campaign sections">
      {Object.entries(sections).map(([id, label]) => <a key={id} href={`#campaign-${id}`}>{label}</a>)}
    </nav>
    <nav className="workbench-mobile-nav" aria-label="Campaign sections">
      {(Object.keys(sections) as Section[]).map(id => <button key={id} type="button" aria-pressed={section === id}
        aria-controls={`campaign-${id}`}
        onClick={() => {
          setMobileView({ campaignId: current.id, section: id })
          window.scrollTo({ top: 0 })
        }}>{sections[id]}</button>)}
    </nav>
    <Materials key={current.id} workspaceId={workspaceId} campaign={current}
      onDraftSaved={() => setDraftVersion(value => value + 1)}
      saveFrame={async affinityFrame => {
        const { id, ...fields } = current
        await persist({ ...fields, strategy: { ...fields.strategy, affinityFrame } }, id)
      }} saveNotes={async notes => {
      await saveCampaignNotes(workspaceId, current.id, notes)
      setCampaigns(list => (list ?? []).map(item => item.id === current.id ? { ...item, notes } : item))
    }} editReel={(files, cut) => onEditReel(current, files, cut)} />
    <Calendar key={current.id} workspaceId={workspaceId} campaignId={current.id} channels={current.channels} refresh={draftVersion + refresh} />
    <Distribution campaign={current} />
  </section>
  }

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
        <button onClick={() => { setMobileView(null); onSelect(campaign.id); window.scrollTo({ top: 0 }) }} aria-label={`Open ${campaign.name}`}>Open campaign</button>
      </article>)}
    </div>
  </section>
}
