import { Link } from 'react-router'
import CountrySelector from './CountrySelector'
import '../pages/RoundTwo.css'
import {footerContent} from '@/data/editable-storefront'
import {useEditorialContent} from '@/lib/editorialContent'

const DISCOVER = [
  { to: '/', label: 'Home' },
  { to: '/shop', label: 'Shop' },
  { to: '/product/lumiclear-target-serum', label: 'Lumiclear Target Serum' },
  { to: '/product/lumiclear-radiance-cream', label: 'Lumiclear Radiance Cream' },
  { to: '/formulation', label: 'Formulation' },
  { to: '/the-ritual', label: 'The Ritual' },
  { to: '/journal', label: 'The Journal' },
]

const HOUSE = [{to:'/our-story',label:'Our Story'},{to:'/our-philosophy',label:'Our Philosophy'},{to:'/our-future',label:'Our Future'},{to:'/founders-letter',label:'Our Founder'},{to:'/skincare-stories',label:'Skincare Stories'}]
export default function Footer() {
  const {content}=useEditorialContent('footer',footerContent)
  const links=content.sections.filter(item=>item.heading&&item.subheading)
  return (
    <footer className="border-t border-[hsl(var(--border))] bg-white">
      <div className="mx-auto max-w-[1400px] px-6 py-16 md:px-10 md:py-20">
        <div className="grid gap-12 md:grid-cols-12">
          <div className="md:col-span-5">
            <p className="font-brand text-2xl font-medium tracking-[0.22em]">SHENERIO</p>
            <p className="mt-1 text-[10px] tracking-[0.5em] text-[hsl(var(--ink-soft))]">LONDON</p>
            <p className="mt-6 max-w-sm text-sm leading-relaxed text-[hsl(var(--ink-soft))]">
              {content.intro}
            </p>
          </div>
          <nav className="md:col-span-3" aria-label="Discover">
            <p className="text-[11px] tracking-luxe-sm">DISCOVER</p>
            <ul className="mt-5 space-y-3">
              {DISCOVER.map((l) => (
                <li key={l.label}>
                  <Link to={l.to} className="text-sm text-[hsl(var(--ink-soft))] transition-opacity duration-300 hover:opacity-50">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <nav className="md:col-span-2" aria-label="Customer care">
            <p className="text-[11px] tracking-luxe-sm">CUSTOMER CARE</p>
            <ul className="mt-5 space-y-3">
              {links.map((link,index) => (
                <li key={link.subheading+'-'+index}>
                  {link.subheading.startsWith('https://')?
                    <a href={link.subheading} className="text-sm text-[hsl(var(--ink-soft))] transition-opacity duration-300 hover:opacity-50">{link.heading}</a>:
                    <Link to={link.subheading} className="text-sm text-[hsl(var(--ink-soft))] transition-opacity duration-300 hover:opacity-50">{link.heading}</Link>}
                </li>
              ))}
            </ul>
          </nav>
          <div className="md:col-span-2">
            <p className="text-[11px] tracking-luxe-sm">OUR HOUSE</p>
            <nav aria-label="Our House" className="footer-house-links">{HOUSE.map(link=><Link key={link.to} to={link.to}>{link.label}</Link>)}</nav><CountrySelector/>
          </div>
        </div>
        <div className="mt-16 flex flex-col items-start justify-between gap-4 border-t border-[hsl(var(--border))] pt-8 text-xs text-[hsl(var(--ink-soft))] md:flex-row md:items-center">
          <span>© SHENERIO. All rights reserved.</span>
          <div className="flex gap-6">
            <Link to="/privacy-policy" className="transition-opacity duration-300 hover:opacity-50">Privacy Policy</Link>
            <Link to="/terms-conditions" className="transition-opacity duration-300 hover:opacity-50">Terms & Conditions</Link>
          </div>
        </div>
      </div>
    </footer>
  )
}
