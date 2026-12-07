import { useEffect, useRef, useState } from 'react'
import { downloadSource } from './calendar-store'

export default function SourcePhotoPreview({ campaignId, name }: { campaignId: string; name: string }) {
  const tile = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)
  const [url, setUrl] = useState('')
  const [failed, setFailed] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const label = name.slice(37)

  useEffect(() => {
    const element = tile.current
    if (!element) return
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setVisible(true)
        observer.disconnect()
      }
    }, { rootMargin: '200px' })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!visible) return
    let active = true
    let objectUrl = ''
    void downloadSource(campaignId, name).then(file => {
      if (!active) return
      objectUrl = URL.createObjectURL(file)
      setUrl(objectUrl)
    }, () => { if (active) setFailed(true) })
    return () => {
      active = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [campaignId, name, visible])

  return <div ref={tile} className="source-photo-preview">
    {url && !failed ? <button type="button" aria-expanded={expanded}
      aria-label={`${expanded ? 'Shrink' : 'Enlarge'} photo: ${label}`}
      className={expanded ? 'source-photo-expanded' : ''}
      onClick={() => setExpanded(current => !current)}>
      <img src={url} alt={label} onError={() => setFailed(true)} />
    </button> : <small>{failed ? 'Preview unavailable. Use Download to view this photo.' : 'Loading photo preview…'}</small>}
  </div>
}
