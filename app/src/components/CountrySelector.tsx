import { useEffect, useId, useState } from 'react'
import { api } from '@/lib/api'
import { marketCountries, selectCountry, useCountryPreference, type MarketCountry } from '@/lib/countries'

type Delivery = { currency: 'GBP'; destinations: Record<MarketCountry, string[]> }

export default function CountrySelector({ enabled = true }: { enabled?: boolean }) {
  const id = useId()
  const country = useCountryPreference()
  const [delivery, setDelivery] = useState<Delivery>()
  const [unavailable, setUnavailable] = useState(false)

  useEffect(() => {
    if (!enabled) return
    const request = new AbortController()
    api<Delivery>('/checkout/delivery-availability', 'GET', undefined, {}, request.signal)
      .then(result => { setDelivery(result); setUnavailable(false) })
      .catch(() => { if (!request.signal.aborted) { setDelivery(undefined); setUnavailable(true) } })
    return () => request.abort()
  }, [enabled])

  const name = country === 'GB' ? 'the United Kingdom' : 'Bangladesh'
  const methods = delivery?.destinations[country]
  const message = methods?.length
    ? `Delivery to ${name}: ${methods.join(', ')}. Rates are shown at checkout.`
    : methods
      ? `Delivery to ${name} is currently unavailable.`
      : unavailable ? 'Delivery availability could not be checked. Please try again at checkout.' : 'Checking delivery availability…'

  return (
    <div className="country-preference">
      <label htmlFor={id}>Your country / region</label>
      <select id={id} value={country} onChange={event => selectCountry(event.target.value)} aria-describedby={`${id}-delivery`}>
        {marketCountries.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
      </select>
      <p id={`${id}-delivery`} aria-live="polite">{message} Prices are in {country === "BD" ? "BDT" : "GBP"} when available.</p>
    </div>
  )
}
