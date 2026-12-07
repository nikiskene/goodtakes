import { cloud, verifyEditorSession } from './Profile'

export const MAX_CALENDAR_VIDEO = 50 * 1024 * 1024
const bucket = 'goodtake-calendar-media'

export type MarketingWorkspace = { id: string; name: string }
export type CalendarDraft = {
  id: string
  title: string
  captions: string
  post_copy: string
  destination: string
  planned_date: string | null
  media_path: string
  has_video: boolean
}
export type DraftFields = Pick<CalendarDraft, 'title' | 'post_copy' | 'destination' | 'planned_date'>

function client() {
  if (!cloud) throw new Error('Calendar is unavailable in this build.')
  return cloud
}

export function calendarError(error: unknown) {
  if (typeof error === 'object' && error && 'message' in error && typeof error.message === 'string') {
    return error.message
  }
  return 'The calendar request failed. Try again.'
}

export async function listWorkspaces(): Promise<MarketingWorkspace[]> {
  const { data, error } = await client().from('goodtake_workspaces').select('id, name').order('name')
  if (error) throw error
  return data
}

export async function listDrafts(workspaceId: string, campaignId?: string): Promise<CalendarDraft[]> {
  const query = client().from('goodtake_calendar_drafts')
    .select('id, title, captions, post_copy, destination, planned_date, media_path, has_video')
    .eq('workspace_id', workspaceId).or('uploaded.eq.true,has_video.eq.false')
  if (campaignId) query.eq('campaign_id', campaignId)
  const { data, error } = await query
    .order('planned_date', { nullsFirst: true }).order('created_at', { ascending: false })
  if (error) throw error
  return data
}

export async function saveReel(workspaceId: string, id: string, file: File, captions: string, campaignId?: string,
  post?: { title: string; channel: string; copy: string },
) {
  if (file.size > MAX_CALENDAR_VIDEO) throw new Error('Calendar uploads are limited to 50 MB. You can still download the MP4.')
  await verifyEditorSession()
  const db = client()
  const drafts = db.from('goodtake_calendar_drafts')
  const insert = await drafts.upsert({
    id, workspace_id: workspaceId, captions, ...(campaignId ? { campaign_id: campaignId } : {}),
    title: post?.title ?? (file.name.replace(/\.mp4$/i, '').slice(0, 160).trim() || 'GoodTake reel'),
    ...(post ? { post_copy: post.copy, destination: post.channel } : {}),
  }, { onConflict: 'id', ignoreDuplicates: true })
  if (insert.error) throw insert.error

  const { data, error } = await drafts.select('uploaded, media_path')
    .eq('id', id).eq('workspace_id', workspaceId).single()
  if (error) throw error
  if (data.uploaded) return

  const upload = await db.storage.from(bucket).upload(data.media_path, file, {
    contentType: 'video/mp4', upsert: true,
  })
  if (upload.error) throw upload.error

  const finish = await drafts.update({ uploaded: true })
    .eq('id', id).eq('workspace_id', workspaceId).select('id').single()
  if (finish.error) throw finish.error
}

export async function updateDraft(id: string, fields: DraftFields) {
  const { error } = await client().from('goodtake_calendar_drafts').update(fields)
    .eq('id', id).or('uploaded.eq.true,has_video.eq.false').select('id').single()
  if (error) throw error
}

export async function openClip(path: string) {
  const { data, error } = await client().storage.from(bucket).createSignedUrl(path, 300)
  if (error) throw error
  return data.signedUrl
}

export const CHANNELS = ['LinkedIn', 'Instagram', 'Substack', 'Newsletter', 'Facebook', 'WhatsApp', 'YouTube', 'Other']
export type CampaignFields = {
  name: string
  description: string
  goal: string
  channels: string[]
  notes: string
  strategy: Record<string, string>
}
export type Campaign = CampaignFields & { id: string }
const sourceBucket = 'goodtake-campaign-sources'

export async function listCampaigns(workspaceId: string): Promise<Campaign[]> {
  const { data, error } = await client().from('goodtake_campaigns')
    .select('id, name, description, goal, channels, notes, strategy')
    .eq('workspace_id', workspaceId).order('created_at', { ascending: false })
  if (error) throw error
  return data
}

export async function saveCampaign(workspaceId: string, fields: CampaignFields, id?: string): Promise<Campaign> {
  const campaigns = client().from('goodtake_campaigns')
  const { name, description, goal, channels, strategy } = fields
  const query = id ? campaigns.update({ name, description, goal, channels, strategy })
    .eq('workspace_id', workspaceId).eq('id', id)
    : campaigns.insert({ ...fields, workspace_id: workspaceId })
  const { data, error } = await query.select('id, name, description, goal, channels, notes, strategy').single()
  if (error) throw error
  return data
}

export async function saveCampaignNotes(workspaceId: string, campaignId: string, notes: string) {
  const { error } = await client().from('goodtake_campaigns').update({ notes })
    .eq('workspace_id', workspaceId).eq('id', campaignId).select('id').single()
  if (error) throw error
}

export async function createCampaignDraft(workspaceId: string, campaignId: string, id: string) {
  const { error } = await client().from('goodtake_calendar_drafts').upsert({
    id, workspace_id: workspaceId, campaign_id: campaignId, has_video: false, title: 'Untitled post',
  }, { onConflict: 'id', ignoreDuplicates: true })
  if (error) throw error
}

export async function listSources(campaignId: string) {
  const { data, error } = await client().storage.from(sourceBucket).list(campaignId, {
    limit: 100, sortBy: { column: 'created_at', order: 'desc' },
  })
  if (error) throw error
  return data
}

export async function uploadSource(campaignId: string, file: File) {
  if (file.size > MAX_CALENDAR_VIDEO) throw new Error(`${file.name} exceeds the 50 MB source upload limit.`)
  const name = file.name.replace(/[^a-zA-Z0-9 ._-]/g, '_').slice(-120)
  const objectName = `${crypto.randomUUID()}-${name}`
  const { error } = await client().storage.from(sourceBucket).upload(`${campaignId}/${objectName}`, file)
  if (error) throw error
  return objectName
}

export async function downloadSource(campaignId: string, name: string) {
  const { data, error } = await client().storage.from(sourceBucket).download(`${campaignId}/${name}`)
  if (error) throw error
  return new File([data], name.slice(37), { type: data.type })
}

export async function saveGeneratedDraft(
  workspaceId: string, campaignId: string, id: string,
  draft: { title: string; channel: string; copy: string },
) {
  const { error } = await client().from('goodtake_calendar_drafts').upsert({
    id, workspace_id: workspaceId, campaign_id: campaignId, has_video: false,
    title: draft.title, destination: draft.channel, post_copy: draft.copy,
  }, { onConflict: 'id', ignoreDuplicates: true })
  if (error) throw error
}

export type SourceReview = {
  object_name: string; location: string; speaker: string; relevance: 'unreviewed' | 'include' | 'exclude'; summary: string; quotes: string[]
}

export async function listSourceReviews(campaignId: string): Promise<SourceReview[]> {
  const { data, error } = await client().from('goodtake_source_reviews')
    .select('object_name, location, speaker, relevance, summary, quotes').eq('campaign_id', campaignId)
  if (error) throw error
  return data
}

export async function saveSourceReview(campaignId: string, review: SourceReview) {
  const { error } = await client().from('goodtake_source_reviews')
    .upsert({ campaign_id: campaignId, ...review }, { onConflict: 'campaign_id,object_name' })
  if (error) throw error
}

export async function listCreativeBatches(campaignId: string) {
  const { data, error } = await client().from('goodtake_creative_batches')
    .select('batch').eq('campaign_id', campaignId).order('created_at', { ascending: false }).limit(50)
  if (error) throw error
  return data.map(item => item.batch)
}

export async function saveCreativeBatch(campaignId: string, id: string, batch: object) {
  const { error } = await client().from('goodtake_creative_batches')
    .upsert({ id, campaign_id: campaignId, batch }, { onConflict: 'id', ignoreDuplicates: true })
  if (error) throw error
}

export async function uploadCampaignArtwork(campaignId: string, name: string, png: Blob) {
  const { error } = await client().storage.from(sourceBucket).upload(`${campaignId}/${name}`, png, { contentType: 'image/png' })
  if (error && !/already exists|duplicate/i.test(error.message)) throw error
}
