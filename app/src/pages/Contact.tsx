import {Feedback} from "@/components/Feedback"
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { Link } from 'react-router'
import Reveal from '@/components/Reveal'
import { contactPayload, validateContact, type ContactValues } from '@/lib/contact'
import { countryPreference } from '@/lib/countries';
import { openCustomerCare } from '@/lib/customerCare'
import { api } from '@/lib/api'

const initialForm: ContactValues = { name: '', email: '', subject: '', order: '', message: '' }
type ContactErrors = Partial<Record<keyof ContactValues, string>>

export default function Contact() {
  const [form, setForm] = useState<ContactValues>(initialForm)
  const [errors, setErrors] = useState<ContactErrors>({})
  const [state, setState] = useState<'idle' | 'pending' | 'received' | 'unavailable' | 'error'>('idle')
  const [receipt, setReceipt] = useState('')
  const [contact, setContact] = useState<{email:string;phone:string}>()
  const formRef = useRef<HTMLFormElement>(null)
  const statusRef = useRef<HTMLDivElement>(null)
  const request = useRef<AbortController | null>(null)

  useEffect(() => () => request.current?.abort(), [])
  useEffect(() => {
    const controller=new AbortController()
    void api<{email:string;phone:string}>('/store-contact','GET',undefined,{},controller.signal)
      .then(value=>{if(!controller.signal.aborted)setContact(value)})
      .catch(()=>{})
    return ()=>controller.abort()
  },[])
  useEffect(() => { if (state === 'received') statusRef.current?.focus() }, [state])

  const set = (key: keyof ContactValues) => (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const value = event.target.value
    setForm(current => ({ ...current, [key]: value }))
    setErrors(current => ({ ...current, [key]: undefined }))
    if (state !== 'pending') setState('idle')
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (state === 'pending') return
    const invalid = validateContact(form)
    setErrors(invalid)
    const first = Object.keys(invalid)[0]
    if (first) {
      formRef.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus()
      return
    }

    const endpoint = import.meta.env.VITE_CONTACT_ENDPOINT
    if (!endpoint) {
      setState('unavailable')
      return
    }

    setState('pending')
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    const timeout = window.setTimeout(() => {
      if (!controller.signal.aborted) {
        controller.abort()
        setState('error')
      }
    }, 12000)

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...contactPayload(form), marketCode: countryPreference() }),
      })
      const result = await response.json().catch(() => null)
      if (controller.signal.aborted) return
      if (response.ok && result?.status === 'received' && typeof result.receiptId === 'string' && result.receiptId.trim()) {
        setReceipt(result.receiptId.trim())
        setState('received')
      } else {
        setState('error')
      }
    } catch {
      if (!controller.signal.aborted) setState('error')
    } finally {
      window.clearTimeout(timeout)
    }
  }

  const inputCls =
    'h-12 w-full border border-[hsl(var(--border))] bg-transparent px-4 text-sm outline-none transition-colors duration-300 placeholder:text-[hsl(var(--ink-soft))] focus:border-[hsl(var(--ink))] focus-visible:ring-1 focus-visible:ring-[hsl(var(--ink))]'
  const fieldProps = (key: keyof ContactValues) => ({
    name: key,
    value: form[key],
    onChange: set(key),
    required: key !== 'order',
    disabled: state === 'pending',
    'aria-invalid': Boolean(errors[key]),
    'aria-describedby': errors[key] ? `c-${key}-error` : undefined,
  })
  const fieldError = (key: keyof ContactValues) => errors[key] && (
    <span id={`c-${key}-error`} className="mt-2 block text-xs text-[hsl(var(--destructive))]">{errors[key]}</span>
  )

  return (
    <div className="pt-[100px] md:pt-[116px]">
      <header className="mx-auto max-w-[900px] px-6 py-16 text-center md:py-24">
        <p className="text-[11px] tracking-luxe-sm text-[hsl(var(--ink-soft))]">CONTACT</p>
        <h1 className="mt-5 font-display text-[44px] font-light leading-[1.12] md:text-[56px]">We are here to help</h1>
        <p className="mx-auto mt-6 max-w-xl text-[15px] leading-[1.7] text-[hsl(var(--ink-soft))]">
          For questions about our products, skincare rituals or general enquiries, our team welcomes your message.
        </p>
      </header>

      <section className="mx-auto grid max-w-[1100px] gap-12 px-6 pb-20 md:grid-cols-12 md:gap-14 md:pb-28">
        <Reveal className="space-y-8 md:col-span-4">
          <div className="border-t border-[hsl(var(--border))] pt-6">
            <h2 className="text-[11px] tracking-luxe-sm">CUSTOMER SERVICE</h2>
            <p className="mt-4 font-display text-2xl font-light">London, United Kingdom</p>
            {contact?.email||contact?.phone?<address className="mt-3 grid gap-2 break-all text-sm not-italic leading-[1.7] text-[hsl(var(--ink-soft))]">
              {contact.email&&<a className="underline" href={'mailto:'+encodeURIComponent(contact.email)}>{contact.email}</a>}
              {contact.phone&&<a className="underline" href={'tel:'+contact.phone.replace(/[^+0-9]/g,'')}>{contact.phone}</a>}
            </address>:<p className="mt-3 text-sm leading-[1.7] text-[hsl(var(--ink-soft))]">You can send a message using the enquiry form or open Customer Care below.</p>}
          </div>
          <div className="border-t border-[hsl(var(--border))] pt-6">
            <h2 className="text-[11px] tracking-luxe-sm">ENQUIRY GUIDANCE</h2>
            <p className="mt-4 text-sm leading-[1.7] text-[hsl(var(--ink-soft))]">
              Looking for product directions, ingredient information or routine guidance?
            </p>
            <div className="mt-5 flex flex-col items-start gap-3">
              <Link
                to="/faq"
                className="text-[11px] tracking-luxe-sm underline underline-offset-8 transition-opacity duration-300 hover:opacity-50"
              >
                FREQUENTLY ASKED QUESTIONS
              </Link>
              <button
                type="button"
                onClick={openCustomerCare}
                className="text-[11px] tracking-luxe-sm text-[hsl(var(--ink-soft))] underline underline-offset-8 transition-opacity duration-300 hover:opacity-50"
              >
                OPEN CUSTOMER CARE
              </button>
            </div>
          </div>
          <div className="border-t border-[hsl(var(--border))] pt-6">
            <h2 className="text-[11px] tracking-luxe-sm">PRIVACY</h2>
            <p className="mt-4 text-xs leading-[1.7] text-[hsl(var(--ink-soft))]">
              Enquiry details are used solely to respond to your message. Please review our{' '}
              <Link to="/privacy-policy" className="underline underline-offset-4 transition-opacity duration-200 hover:opacity-60">
                Privacy Policy
              </Link>{' '}
              availability notice.
            </p>
          </div>
        </Reveal>

        <Reveal className="md:col-span-8" delay={120}>
          {state === 'received' ? (
            <div
              ref={statusRef}
              tabIndex={-1}
              className="contact-status flex h-full min-h-[320px] flex-col items-center justify-center bg-[hsl(var(--blush-soft))] p-10 text-center"
              role="status"
            >
              <p className="font-display text-3xl font-light">Thank you for your enquiry</p>
              <p className="mt-4 max-w-md text-sm leading-[1.7] text-[hsl(var(--ink-soft))]">
                The service has confirmed receipt of your message. Reference: {receipt}
              </p>
              <button
                type="button"
                className="mt-8 border border-[hsl(var(--ink))] px-8 py-3 text-[11px] tracking-luxe-sm transition-colors duration-300 hover:bg-[hsl(var(--ink))] hover:text-white"
                onClick={() => {
                  setForm(initialForm)
                  setErrors({})
                  setReceipt('')
                  setState('idle')
                }}
              >
                START ANOTHER ENQUIRY
              </button>
            </div>
          ) : (
            <form ref={formRef} onSubmit={submit} className="grid gap-5 border-t border-[hsl(var(--border))] pt-6 sm:grid-cols-2" noValidate>
              <div>
                <label htmlFor="c-name" className="mb-2 block text-[11px] tracking-luxe-sm">FULL NAME</label>
                <input id="c-name" className={inputCls} autoComplete="name" maxLength={120} {...fieldProps('name')} />
                {fieldError('name')}
              </div>
              <div>
                <label htmlFor="c-email" className="mb-2 block text-[11px] tracking-luxe-sm">EMAIL ADDRESS</label>
                <input id="c-email" type="email" className={inputCls} autoComplete="email" maxLength={254} {...fieldProps('email')} />
                {fieldError('email')}
              </div>
              <div>
                <label htmlFor="c-subject" className="mb-2 block text-[11px] tracking-luxe-sm">ENQUIRY SUBJECT</label>
                <input id="c-subject" className={inputCls} maxLength={160} {...fieldProps('subject')} />
                {fieldError('subject')}
              </div>
              <div>
                <label htmlFor="c-order" className="mb-2 block text-[11px] tracking-luxe-sm">ORDER NUMBER (OPTIONAL)</label>
                <input id="c-order" className={inputCls} maxLength={100} {...fieldProps('order')} />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="c-message" className="mb-2 block text-[11px] tracking-luxe-sm">YOUR MESSAGE</label>
                <textarea
                  id="c-message"
                  rows={6}
                  maxLength={2000}
                  className="w-full resize-y border border-[hsl(var(--border))] bg-transparent px-4 py-3 text-sm outline-none transition-colors duration-300 placeholder:text-[hsl(var(--ink-soft))] focus:border-[hsl(var(--ink))] focus-visible:ring-1 focus-visible:ring-[hsl(var(--ink))]"
                  {...fieldProps('message')}
                />
                {fieldError('message')}
              </div>
              <div className="sm:col-span-2">
                {!import.meta.env.VITE_CONTACT_ENDPOINT && state !== 'error' && (
                  <p className="mb-4 text-sm leading-relaxed text-[hsl(var(--ink-soft))]">
                    Enquiry delivery awaits connection. This preview sends and stores no enquiry details.
                  </p>
                )}
                {(state === 'unavailable' || state === 'error') && (
                  <Feedback tone="error" title="Your message needs attention">
                    {state === 'unavailable'
                      ? 'Enquiry submission is awaiting connection. Your message has not been sent or saved.'
                      : 'Your enquiry could not be sent or confirmed. Please try again.'}
                  </Feedback>
                )}
                <button
                  type="submit"
                  disabled={state === 'pending'}
                  className="bg-[hsl(var(--ink))] px-10 py-4 text-[11px] tracking-luxe-sm text-white transition-opacity duration-300 hover:opacity-80 disabled:opacity-60"
                >
                  {state === 'pending' ? 'SENDING ENQUIRY…' : 'SEND ENQUIRY'}
                </button>
              </div>
            </form>
          )}
        </Reveal>
      </section>
    </div>
  )
}
