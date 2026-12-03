import { useEffect, useRef, useState } from 'react'
import { calendarError, downloadSource, saveGeneratedDraft, type Campaign } from './calendar-store'
import { collectEvidence, evidenceKind, generatePosts, quoteCard, type Evidence, type GeneratedPost, type CampaignReel } from './campaign-generation'

type Proposal = GeneratedPost & { id: string; visual?: string }
const formats = { text: 'Written post', quote: 'Quote visual', reel: 'Reel' }

function ProposalCard({ proposal, sourceName, onSave, onEdit }: {
  proposal: Proposal
  sourceName: string
  onSave: (copy: string) => Promise<void>
  onEdit: (copy: string) => Promise<void>
}) {
  const [copy, setCopy] = useState(proposal.copy)
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)

  async function run(task: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setStatus('')
    try { await task() }
    catch (failure) { setStatus(calendarError(failure)) }
    finally { setBusy(false) }
  }

  return <article className="surface stack">
    <div><p>{proposal.channel} · {formats[proposal.format]}</p><h3>{proposal.title}</h3></div>
    {sourceName && <p>Source · {sourceName}</p>}
    {proposal.format === 'quote' && proposal.visual && <img className="generated-visual" src={proposal.visual}
      alt={proposal.attribution ? `${proposal.quote} — ${proposal.attribution}` : proposal.quote} />}
    {proposal.format === 'reel' && <p>Suggested excerpt · {proposal.start.toFixed(1)}–{proposal.end.toFixed(1)} seconds</p>}
    <label>Post copy<textarea rows={5} value={copy} disabled={saved || busy} onChange={event => setCopy(event.target.value)} /></label>
    <div className="actions">
      <button className="primary" disabled={busy || saved || !copy.trim()} onClick={() => void run(async () => {
        await onSave(copy)
        setSaved(true)
        setStatus('Added to campaign posts.')
      })}>{saved ? 'Draft added' : 'Add post draft'}</button>
      {proposal.visual && <a className="web-download" href={proposal.visual} download="goodtake-quote.png">Download visual</a>}
      {proposal.format === 'reel' && <button disabled={busy} onClick={() => void run(() => onEdit(copy))}>Open suggested cut</button>}
    </div>
    {status && <p role="status">{status}</p>}
  </article>
}

export default function CampaignGeneration({ workspaceId, campaign, files, sourceBusy, onSaved, onEditReel }: {
  workspaceId: string
  campaign: Campaign
  files: string[]
  sourceBusy: boolean
  onSaved: () => void
  onEditReel: (files?: File[], cut?: CampaignReel) => void
}) {
  const [language, setLanguage] = useState('english')
  const [generatedLanguage, setGeneratedLanguage] = useState('english')
  const [selected, setSelected] = useState<string[] | null>(null)
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const [skipped, setSkipped] = useState<string[]>([])
  const [proposals, setProposals] = useState<Proposal[]>([])
  const [sources, setSources] = useState<{ evidence: Evidence[]; names: string[] }>({ evidence: [], names: [] })
  const job = useRef<AbortController | null>(null)
  const supported = files.filter(evidenceKind)
  const included = selected?.filter(name => supported.includes(name)) ?? supported.slice(0, 8)
  const hasRecording = included.some(name => ['audio', 'video'].includes(evidenceKind(name) ?? ''))

  useEffect(() => () => job.current?.abort(), [])

  async function generate() {
    if (job.current) return
    const controller = new AbortController()
    job.current = controller
    setError('')
    setSkipped([])
    setProgress('Preparing source material…')
    try {
      const { sources: evidence, skipped: unreadable } = await collectEvidence(
        campaign.id, included, language, setProgress, controller.signal,
      )
      controller.signal.throwIfAborted()
      setSkipped(unreadable)
      setProgress('Drafting campaign posts…')
      const posts = await generatePosts(campaign.id, evidence, controller.signal)
      const rendered = await Promise.all(posts.map(async proposal => {
        const image = evidence.find(source => source.id === proposal.source)?.image
        const visual = proposal.format === 'quote' ? await quoteCard(proposal.quote, proposal.attribution, image) : undefined
        return { ...proposal, id: crypto.randomUUID(), visual }
      }))
      controller.signal.throwIfAborted()
      setSources({ evidence, names: included })
      setGeneratedLanguage(language)
      setProposals(rendered)
    } catch (failure) {
      if (!controller.signal.aborted) setError(calendarError(failure))
    } finally {
      job.current = null
      if (!controller.signal.aborted) setProgress('')
    }
  }

  return <section className="surface stack">
    <h2>Generate posts</h2>
    <p>GoodTake sends saved notes, readable text, thumbnails, and transcripts to OpenAI to draft posts. It transcribes recordings on this device. Choose up to eight files per run.</p>
    {files.length > supported.length && <p>Generation supports photos, text notes, subtitle files, and supported audio and video. Other uploads stay in Source material.</p>}
    {supported.length > 0 && <details>
      <summary>Included files ({included.length})</summary>
      <ul className="campaign-source-list">{supported.map(name => <li key={name}><label className="check">
        <input type="checkbox" checked={included.includes(name)} disabled={!!progress || (!included.includes(name) && included.length >= 8)}
          onChange={event => setSelected(event.target.checked ? [...included, name] : included.filter(item => item !== name))} />
        {name.slice(37)}
      </label></li>)}</ul>
    </details>}
    {hasRecording && <label>Recording language<select value={language} disabled={!!progress}
      onChange={event => setLanguage(event.target.value)}>
      <option value="english">English</option><option value="german">German</option>
      <option value="spanish">Spanish</option><option value="french">French</option><option value="chinese">Chinese</option>
    </select></label>}
    <div className="actions">
      <button className="primary" disabled={sourceBusy || !!progress || (!included.length && !campaign.notes.trim())} onClick={() => void generate()}>
        {proposals.length ? 'Generate another batch' : 'Generate from material'}
      </button>
    </div>
    {progress && <p role="status">{progress}</p>}
    {skipped.length > 0 && <p role="status">Could not read: {skipped.join(', ')}.</p>}
    {error && <p role="alert">{error}</p>}
    {proposals.length > 0 && <div className="campaign-grid">
      {proposals.map(proposal => <ProposalCard key={proposal.id} proposal={proposal}
        sourceName={sources.evidence.find(item => item.id === proposal.source)?.name
          || (proposal.format === 'quote' ? sources.evidence.find(item => item.id === proposal.quoteSource)?.name
            || (proposal.quoteSource === 'notes' ? 'Campaign notes' : '') : '')}
        onSave={async copy => {
          await saveGeneratedDraft(workspaceId, campaign.id, proposal.id, { ...proposal, copy })
          onSaved()
        }}
        onEdit={async copy => {
          if (proposal.format !== 'reel') return
          const name = sources.names[Number(proposal.source)]
          if (!name) throw new Error('The original clip could not be found.')
          onEditReel([await downloadSource(campaign.id, name)], {
            start: proposal.start, end: proposal.end, language: generatedLanguage,
            post: { title: proposal.title, channel: proposal.channel, copy },
          })
        }} />)}
    </div>}
  </section>
}
