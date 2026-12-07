import SourcePhotoPreview from './SourcePhotoPreview'
import { framePrefix, readFrame, renderAffinityCard } from './affinity-frame'
import { useEffect, useRef, useState } from 'react'
import { calendarError, downloadSource, listCreativeBatches, saveCreativeBatch, saveGeneratedDraft, uploadCampaignArtwork, type Campaign, type SourceReview } from './calendar-store'
import { collectEvidence, evidenceKind, generatePosts, jpegThumbnail, quoteCard, type GeneratedPost, type CampaignReel } from './campaign-generation'

type Proposal = GeneratedPost & { id: string }
type Batch = { idea?: string; posts: Proposal[]; names: string[]; language: string; style: string; affinityFrame?: string; createdAt: string }
const stageLabels = ['Observation', 'Question', 'Relate', 'Flip to ego', 'Suggest', 'Verify', 'Close']
const formats = { text: 'Written post', quote: 'Quote visual', reel: 'Reel' }

function ProposalCard({ proposal, sourceName, sourceTags, photo, style, affinityFrame, campaignId, onSave, onEdit }: {
  proposal: Proposal
  sourceName: string
  sourceTags: string
  photo: string | undefined
  style: string
  affinityFrame?: string
  campaignId: string
  onSave: (copy: string, visual: string) => Promise<void>
  onEdit: (copy: string) => Promise<void>
}) {
  const followUp = proposal.followUp === true
  const [copy, setCopy] = useState(proposal.copy)
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [visual, setVisual] = useState('')
  const [visualError, setVisualError] = useState('')
  const stage = proposal.stage ? stageLabels.indexOf(proposal.stage) + 1 : 0
  useEffect(() => {
    if (proposal.format !== 'quote' || followUp) return
    const { quote, attribution } = proposal
    let active = true
    let archivedUrl = ''
    const frame = readFrame(affinityFrame)
    async function render() {
      if (frame) {
        const archive = await downloadSource(campaignId, `${framePrefix}creative-${proposal.id}.png`).catch(() => null)
        if (archive && active) {
          archivedUrl = URL.createObjectURL(archive)
          return archivedUrl
        }
      }
      const image = photo ? await downloadSource(campaignId, photo).then(jpegThumbnail).catch(() => undefined) : undefined
      if (!frame) return quoteCard(quote, attribution, image, style)
      return renderAffinityCard(frame, await downloadSource(campaignId, frame.asset), quote, attribution, image)
    }
    void render().then(
      result => { if (active) setVisual(result) },
      failure => { if (active) setVisualError(calendarError(failure)) },
    )
    return () => { active = false; if (archivedUrl) URL.revokeObjectURL(archivedUrl) }
  }, [proposal, photo, style, affinityFrame, campaignId, followUp])

  async function run(task: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setStatus('')
    try { await task() }
    catch (failure) { setStatus(calendarError(failure)) }
    finally { setBusy(false) }
  }

  return <article className="surface stack">
    <div>
      {stage > 0 && <p className="creative-stage">Stage {stage} · {proposal.stage}</p>}
      <p>{proposal.channel} · {followUp ? 'Private follow-up' : formats[proposal.format]}</p>
      <h3>{proposal.title}</h3></div>
    {sourceName && <p>Source · {sourceName}{sourceTags && ` · ${sourceTags}`}</p>}
    {proposal.evidence && <blockquote>{proposal.evidence}</blockquote>}
    {proposal.format === 'text' && photo && <SourcePhotoPreview campaignId={campaignId} name={photo} />}
    {proposal.format === 'quote' && photo && <p>Photo · {photo.slice(37)}</p>}
    {followUp && <p>{proposal.stage === 'Verify'
      ? 'Use only after someone has expressed interest.'
      : 'Use only after the person confirms the next step.'}</p>}
    {proposal.format === 'quote' && !followUp && <p className="creative-frame-status">
      {readFrame(affinityFrame) ? 'Campaign frame' : 'Built-in quote style'}
    </p>}
    {proposal.format === 'quote' && !followUp && !visual && <p role={visualError ? 'alert' : 'status'}>
      {visualError ? `Could not render quote visual. ${visualError}` : 'Rendering quote visual…'}
    </p>}
    {proposal.format === 'quote' && visual && <img className="generated-visual" src={visual}
      alt={proposal.attribution ? `${proposal.quote} — ${proposal.attribution}` : proposal.quote} />}
    {proposal.format === 'reel' && <p>Suggested excerpt · {proposal.start.toFixed(1)}–{proposal.end.toFixed(1)} seconds</p>}
    <label>Post copy<textarea rows={5} value={copy} disabled={saved || busy} onChange={event => setCopy(event.target.value)} /></label>
    <div className="actions">
      {followUp ? <button type="button" disabled={!copy.trim()} onClick={() => void run(async () => {
        await navigator.clipboard.writeText(copy)
        setStatus('Follow-up copied.')
      })}>Copy follow-up</button> : <button className="primary" disabled={busy || saved || !copy.trim() || (proposal.format === 'quote' && !visual)} onClick={() => void run(async () => {
        await onSave(copy, visual)
        setSaved(true)
        setStatus('Added to campaign posts.')
      })}>{saved ? 'Draft added' : 'Add post draft'}</button>}
      {visual && <a className="web-download" href={visual} download="goodtake-quote.png">Download visual</a>}
      {!followUp && proposal.format === 'reel' && <button disabled={busy} onClick={() => void run(() => onEdit(copy))}>Open suggested cut</button>}
    </div>
    {status && <p role="status">{status}</p>}
  </article>
}

export default function CampaignGeneration({ workspaceId, campaign, files, reviews, sourceBusy, onSaved, onEditReel }: {
  workspaceId: string
  campaign: Campaign
  files: string[]
  reviews: SourceReview[]
  sourceBusy: boolean
  onSaved: () => void
  onEditReel: (files?: File[], cut?: CampaignReel) => void
}) {
  const [language, setLanguage] = useState('english')
  const [selected, setSelected] = useState<string[] | null>(null)
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const [skipped, setSkipped] = useState<string[]>([])
  const [batches, setBatches] = useState<Batch[] | null>(null)
  const [batchIndex, setBatchIndex] = useState(0)
  const batch = batches?.[batchIndex]
  const proposals = batch?.posts ?? []
  const sourceName = (id: string) => id === 'notes' ? 'Campaign notes' : id ? batch?.names[Number(id)]?.slice(37) : ''
  const job = useRef<AbortController | null>(null)
  const supported = files.filter(name => evidenceKind(name) && !reviews.some(item =>
    item.object_name === name && item.relevance === 'exclude'))
  const preferred = [...supported].sort((a, b) => Number(reviews.some(item => item.object_name === b && item.relevance === 'include'))
    - Number(reviews.some(item => item.object_name === a && item.relevance === 'include')))
  const included = selected?.filter(name => supported.includes(name)) ?? preferred.slice(0, 8)
  const hasRecording = included.some(name => ['audio', 'video'].includes(evidenceKind(name) ?? ''))

  useEffect(() => {
    let active = true
    void listCreativeBatches(campaign.id).then(
      result => { if (active) setBatches(result) },
      error => { if (active) setError(calendarError(error)) },
    )
    return () => { active = false; job.current?.abort() }
  }, [campaign.id])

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
      const tagged = evidence.map(source => {
        const review = reviews.find(item => item.object_name === included[Number(source.id)])
        return { ...source, location: review?.location, speaker: review?.speaker, relevance: review?.relevance, summary: review?.summary, quotes: review?.quotes }
      })
      const { idea, posts } = await generatePosts(campaign.id, tagged, controller.signal)
      const next = {
        idea, posts: posts.map(post => ({ ...post, id: crypto.randomUUID() })),
        names: included, language, style: campaign.strategy.visualStyle ?? 'mat', affinityFrame: campaign.strategy.affinityFrame, createdAt: new Date().toISOString(),
      }
      await saveCreativeBatch(campaign.id, crypto.randomUUID(), next)
      controller.signal.throwIfAborted()
      setBatches(current => [next, ...(current ?? [])])
      setBatchIndex(0)
    } catch (failure) {
      if (!controller.signal.aborted) setError(calendarError(failure))
    } finally {
      job.current = null
      if (!controller.signal.aborted) setProgress('')
    }
  }

  return <section id="campaign-creatives" className="surface stack">
    <h2>Creatives</h2>
    <p>GoodTake sends saved notes, readable text, thumbnails, and transcripts to OpenAI to draft posts. It transcribes recordings on this device. Choose up to eight files per run.</p>
    {files.some(name => !evidenceKind(name)) && <p>Generation supports photos, text notes, subtitle files, and supported audio and video. Other uploads stay in Source material.</p>}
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
    {batches && batches.length > 1 && <label>Creative batches<select value={batchIndex}
      onChange={event => setBatchIndex(Number(event.target.value))}>
      {batches.map((item, index) => <option value={index} key={item.posts[0].id}>
        {new Date(item.createdAt).toLocaleString()} · {item.posts.length} posts
      </option>)}
    </select></label>}
    {batch && <p className="creative-frame-status">
      {readFrame(batch.affinityFrame) ? 'This batch uses the saved campaign frame.' : 'This batch uses a built-in quote style.'}
      {!proposals.some(post => post.format === 'quote') && ' This batch has no quote visual. Select a readable transcript or recording and generate another batch.'}
    </p>}
    {batch?.idea && <p><strong>Campaign idea</strong> {batch.idea}</p>}
    {proposals.length > 0 && <div className="campaign-grid">
      {proposals.map(proposal => {
        const sourceId = proposal.format === 'quote' ? proposal.quoteSource : proposal.source
        const media = proposal.source ? batch?.names[Number(proposal.source)] : undefined
        const review = reviews.find(item => item.object_name === batch?.names[Number(sourceId)])
        return <ProposalCard key={proposal.id} proposal={proposal}
        sourceName={sourceName(sourceId) || ''}
        sourceTags={[review?.speaker, review?.location].filter(Boolean).join(' · ')}
        campaignId={campaign.id} style={batch?.style ?? 'mat'} affinityFrame={batch?.affinityFrame}
        photo={media && evidenceKind(media) === 'photo' ? media : undefined}
        onSave={async (copy, visual) => {
          if (batch?.affinityFrame && visual) {
            const png = await fetch(visual).then(response => response.blob())
            await uploadCampaignArtwork(campaign.id, `${framePrefix}creative-${proposal.id}.png`, png)
          }
          await saveGeneratedDraft(workspaceId, campaign.id, proposal.id, { ...proposal, copy })
          onSaved()
        }}
        onEdit={async copy => {
          if (proposal.format !== 'reel') return
          const name = batch?.names[Number(proposal.source)]
          if (!name) throw new Error('The original clip could not be found.')
          onEditReel([await downloadSource(campaign.id, name)], {
            start: proposal.start, end: proposal.end, language: batch?.language ?? language,
            post: { title: proposal.title, channel: proposal.channel, copy },
          })
        }} />
      })}
    </div>}
  </section>
}
