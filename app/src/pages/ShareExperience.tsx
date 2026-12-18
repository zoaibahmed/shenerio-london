import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { Feedback } from '@/components/Feedback'
import { readableError } from '@/lib/notifications'
import { useAuth, SessionStatus } from '@/context/AuthContext'
import { api, apiBase, sessionHeaders } from '@/lib/api'
import './CustomerAccount.css'
import './EditorialPages.css'
import './RoundTwo.css'
import '../components/SkincareStories.css'

type Contribution = { _id: string; kind: string; text: string; status: string; createdAt: string; removalRequested?: boolean }

const contributions = {
  story: 'Personal story',
  reviews: 'Written product experience',
  media: 'Photograph',
  video: 'Short film',
  comparisons: 'Before and after',
} as const
type ContributionKind = keyof typeof contributions
const imageTypes = ['image/jpeg', 'image/png', 'image/webp']

function checkFile(file: File) {
  const video = file.type === 'video/mp4'
  if (!(video || imageTypes.includes(file.type)) || file.size > (video ? 25 : 5) * 1024 * 1024)
    throw Error('Choose JPEG, PNG or WebP photographs up to 5 MB, or MP4 video up to 25 MB.')
}

async function upload(file: File) {
  const data = new FormData()
  data.append('file', file)
  const response = await fetch(apiBase + '/customer-assets', {
    method: 'POST',
    headers: sessionHeaders(),
    body: data,
  })
  const result = await response.json()
  if (!response.ok) throw Error(result.message || 'Upload failed.')
  return result.url as string
}

export default function ShareExperience() {
  const contributionForm = useRef<HTMLFormElement>(null)
  const auth = useAuth()
  const [kind, setKind] = useState<ContributionKind>('story')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [failed, setFailed] = useState(false)
  const [noticeArea, setNoticeArea] = useState<'form' | 'history'>('form')
  const [history, setHistory] = useState<{ ownerId: string; items: Contribution[] } | null>(null)
  const [listError, setListError] = useState('')
  const [withdrawing, setWithdrawing] = useState('')
  const signedIn = auth.status === 'authenticated'
  const ownerId = auth.user?._id
  const items = history && history.ownerId === ownerId ? history.items : null

  useEffect(() => {
    if (!signedIn || !ownerId) return
    const controller = new AbortController()
    void api<{ items: Contribution[] }>('/submissions', 'GET', undefined, {}, controller.signal)
      .then(result => setHistory({ ownerId, items: result.items }))
      .catch(error => { if (!controller.signal.aborted) setListError(readableError(error)) })
    return () => controller.abort()
  }, [signedIn, ownerId])

  async function refresh() {
    if (!ownerId) return
    try {
      const result = await api<{ items: Contribution[] }>('/submissions')
      setHistory({ ownerId, items: result.items })
      setListError('')
    } catch (error) {
      setListError(readableError(error))
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const element = event.currentTarget
    const form = new FormData(element)
    setBusy(true)
    setNoticeArea('form')
    setMessage('')
    setFailed(false)
    try {
      const files = ['image', 'video', 'before', 'after'].flatMap(key => {
        const file = form.get(key)
        return file instanceof File && file.size ? [{ key, file }] : []
      })
      const text = String(form.get('text') || '').trim()
      const consent = form.get('consent') === 'on'
      if (text.length < 10) throw Error('Please tell us a little more about your experience.')
      if (!consent) throw Error('Please confirm that you give permission for review and possible publication.')
      files.forEach(({ file }) => checkFile(file))
      const record: Record<string, unknown> = {
        kind: kind === 'story' ? (files.length ? 'media' : 'reviews') : kind === 'video' ? 'media' : kind,
        productId: String(form.get('productId') || ''),
        personalStory: kind === 'story',
        text,
        consent,
      }
      for (const { key, file } of files) record[key] = await upload(file)
      await api('/submissions', 'POST', record)
      setMessage('Your contribution is saved privately. It will only appear publicly after review and approval.')
      element.reset()
      setKind('story')
      await refresh()
    } catch (error) {
      setFailed(true)
      setMessage(readableError(error))
    } finally {
      setBusy(false)
    }
  }

  async function withdraw(item: Contribution) {
    setBusy(true)
    setNoticeArea('history')
    setMessage('')
    setFailed(false)
    try {
      await api('/submissions/' + item.kind + '/' + item._id + '/withdraw', 'POST', {})
      setMessage('Publication permission withdrawn. Your contribution is no longer public.')
      setWithdrawing('')
      await refresh()
    } catch (error) {
      setFailed(true)
      setMessage(readableError(error))
    } finally {
      setBusy(false)
    }
  }

  if (auth.status === 'checking' || auth.status === 'error') return <SessionStatus />
  const hasPhotograph = ['story', 'media', 'video'].includes(kind)
  const hasFilm = ['story', 'video'].includes(kind)
  const hasComparison = kind === 'comparisons'

  return (
    <section className="account-experience customer-shell share-experience">
      <Link to="/account" className="share-back-link">← Back to your account</Link>
      <header className="share-opening">
        <div>
          <p className="editorial-kicker">Skincare Stories</p>
          <h1 className="section-title">Share your ritual.</h1>
          <p>Tell us about your routine in your own words. An original photograph or a short film can bring your story to life.</p>
          <div className="stories-actions">
            {signedIn
              ? <button type="button" className="editorial-button" onClick={() => {
                contributionForm.current?.focus({ preventScroll: true })
                contributionForm.current?.scrollIntoView({ block: 'start' })
              }}>Write your story</button>
              : <Link to="/account?next=share" className="editorial-button">Sign in to share</Link>}
            <Link className="editorial-link" to="/skincare-stories">Explore Skincare Stories</Link>
          </div>
        </div>
        <figure>
          <img src="/assets/community-study-1200.webp" srcSet="/assets/community-study-640.webp 640w, /assets/community-study-1200.webp 1200w" sizes="(max-width: 767px) 87vw, 42vw" width="1200" height="800" alt="A dropper held over the back of a hand during a skincare routine." />
          <figcaption>Serum application · Editorial photograph</figcaption>
        </figure>
      </header>
      {signedIn && <>
        <div className="share-workspace">
          <form ref={contributionForm} tabIndex={-1} aria-labelledby="share-form-title" onSubmit={submit}>
            <h2 id="share-form-title">Your contribution</h2>
            <fieldset disabled={busy} className="share-fields">
              <div className="share-selects">
                <label>Contribution type
                  <select value={kind} onChange={event => setKind(event.target.value as ContributionKind)}>
                    {Object.entries(contributions).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
                <label><span>Product {kind === 'story' && <small>(optional)</small>}</span>
                  <select name="productId" required={kind !== 'story'}>
                    <option value="">Select a product</option>
                    <option value="serum">LUMICLEAR Target Serum</option>
                    <option value="cream">LUMICLEAR Radiance Cream</option>
                  </select>
                </label>
              </div>
              <label>Your experience and routine
                <textarea name="text" required minLength={10} maxLength={5000} rows={6} aria-describedby="story-writing-hint" />
                <small id="story-writing-hint">Tell us what you use and how it fits into your day.</small>
              </label>
              {(hasPhotograph || hasFilm || hasComparison) && <div className="share-attachments" aria-label="Photographs and film">
                {hasPhotograph && <label><span>{kind === 'video' ? 'Poster photograph' : 'Photograph'} {kind === 'story' && <small>(optional)</small>}</span>
                  <input name="image" type="file" accept={imageTypes.join(',')} required={kind !== 'story'} aria-describedby="story-photo-hint" />
                  <small id="story-photo-hint">JPEG, PNG or WebP · up to 5 MB</small>
                </label>}
                {hasFilm && <label><span>Film {kind === 'story' && <small>(optional)</small>}</span>
                  <input name="video" type="file" accept="video/mp4" required={kind === 'video'} aria-describedby="story-film-hint" />
                  <small id="story-film-hint">MP4 · up to 25 MB</small>
                </label>}
                {hasComparison && ['before', 'after'].map(key => <label key={key}>{key === 'before' ? 'Before photograph' : 'After photograph'}
                  <input name={key} type="file" accept={imageTypes.join(',')} required />
                  <small>JPEG, PNG or WebP · up to 5 MB</small>
                </label>)}
              </div>}
              <label className="share-consent">
                <input name="consent" type="checkbox" required />
                <span>I own this content, have permission from everyone shown, and give SHENERIO permission to review and potentially publish it with my name. This is my genuine experience.</span>
              </label>
              <button className="editorial-button">{busy ? 'Saving privately…' : 'Submit for review'}</button>
            </fieldset>
            {noticeArea === 'form' && message && <Feedback tone={failed ? 'error' : 'success'} title={failed ? 'Check your contribution' : 'Contribution saved'}>{message}</Feedback>}
          </form>
          <aside className="share-review-note">
            <h2>What happens next</h2>
            <p>We review every contribution privately. Once a story is approved, it may appear in Skincare Stories.</p>
            <p>You can follow the review here or withdraw publication permission at any time.</p>
            <Link className="editorial-link" to="/privacy-policy">Privacy information</Link>
          </aside>
        </div>
        <section className="share-history" aria-labelledby="my-stories">
          <h2 id="my-stories">Your contributions</h2>
          {listError && <Feedback tone="error" title="Your contributions could not be loaded">{listError}<button type="button" onClick={() => void refresh()}>Try again</button></Feedback>}
          {!listError && !items && <p role="status">Loading your contributions…</p>}
          {!listError && items?.length === 0 && <p>Your submissions and their review status will appear here.</p>}
          {items?.map(item => <article key={item._id}>
            <div>
              <span className="share-status">{item.removalRequested ? 'Permission withdrawn' : item.status === 'draft' ? 'Awaiting review' : item.status === 'approved' ? 'Published' : item.status === 'rejected' ? 'Not approved' : 'Unpublished'}</span>
              <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleDateString('en-GB')}</time>
            </div>
            <p>{item.text}</p>
            {!item.removalRequested && (withdrawing === item._id
              ? <div className="share-withdraw">
                <p>Withdraw permission and remove this contribution from the website?</p>
                <button disabled={busy} onClick={() => void withdraw(item)}>Withdraw permission</button>
                <button disabled={busy} onClick={() => setWithdrawing('')}>Keep permission</button>
              </div>
              : <button className="editorial-link" disabled={busy} onClick={() => setWithdrawing(item._id)}>Withdraw permission / request removal</button>)}
          </article>)}
          {noticeArea === 'history' && message && <Feedback tone={failed ? 'error' : 'success'} title={failed ? 'Couldn’t withdraw permission' : 'Contribution updated'}>{message}</Feedback>}
        </section>
      </>}
    </section>
  )
}
