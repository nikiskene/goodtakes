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

export async function listDrafts(workspaceId: string): Promise<CalendarDraft[]> {
  const { data, error } = await client().from('goodtake_calendar_drafts')
    .select('id, title, captions, post_copy, destination, planned_date, media_path')
    .eq('workspace_id', workspaceId).eq('uploaded', true)
    .order('planned_date', { nullsFirst: true }).order('created_at', { ascending: false })
  if (error) throw error
  return data
}

export async function saveReel(workspaceId: string, id: string, file: File, captions: string) {
  if (file.size > MAX_CALENDAR_VIDEO) throw new Error('Calendar uploads are limited to 50 MB. You can still download the MP4.')
  await verifyEditorSession()
  const db = client()
  const drafts = db.from('goodtake_calendar_drafts')
  const insert = await drafts.upsert({
    id, workspace_id: workspaceId, captions,
    title: file.name.replace(/\.mp4$/i, '').slice(0, 160).trim() || 'GoodTake reel',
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
    .eq('id', id).eq('uploaded', true).select('id').single()
  if (error) throw error
}

export async function openClip(path: string) {
  const { data, error } = await client().storage.from(bucket).createSignedUrl(path, 300)
  if (error) throw error
  return data.signedUrl
}
