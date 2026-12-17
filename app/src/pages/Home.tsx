import { useCart } from '@/context/CartContext';
import AddToBagButton from '@/components/AddToBagButton'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import Reveal from '@/components/Reveal'
import HomeVideoBand from '@/components/HomeVideoBand'
import HomeFormulation from '@/components/HomeFormulation'
import HomeCustomerExperiences from '@/components/HomeCustomerExperiences'
import HomeBeforeAfter from '@/components/HomeBeforeAfter'
import ProductImageHover from '@/components/ProductImageHover'
import HouseNewsletter from '@/components/HouseNewsletter'
import FormulationNote from '@/components/FormulationNote'
import { products, formatPrice } from '@/data/products'
import { textureFilm } from '@/data/homepage'
import { homepageCampaign } from '@/data/editable-storefront'
import { useEditorialContent } from '@/lib/editorialContent'

const SLIDE_COUNT = 3
const AUTOPLAY_MS = 6500

const RITUAL_STEPS = [
  {
    step: 'STEP 01 — TREAT',
    timing: 'MORNING & EVENING · AFTER CLEANSING',
    p: products[0],
    webp: '/assets/home-serum-lifestyle-960.webp',
    guide: 'Apply first onto freshly cleansed skin. A lightweight, hydration-focused step that prepares the complexion before moisturising.',
  },
  {
    step: 'STEP 02 — NOURISH',
    timing: 'MORNING & EVENING · SEAL & CONDITION',
    p: products[1],
    webp: '/assets/home-cream-lifestyle-960.webp',
    guide: 'Follow once the serum has settled. A nourishing moisturising step that leaves skin feeling soft, comforted and balanced.',
  },
]

function useReducedMotion() {
  const [reduced, setReduced] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setReduced(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  return reduced
}

function HeroSlider() {
  const {content}=useEditorialContent('homepage-campaign',homepageCampaign)
  const silk=content.images.find(image=>image.slot==='silk')??homepageCampaign.images[0]
  const texture=content.images.find(image=>image.slot==='texture')??homepageCampaign.images[1]
  const [index, setIndex] = useState(0)
  const [interacting, setInteracting] = useState(false)
  const [slideTwoReady, setSlideTwoReady] = useState(false)
  const timer = useRef<number | null>(null)
  const reducedMotion = useReducedMotion()

  const go = useCallback((next: number) => {
    const target = ((next % SLIDE_COUNT) + SLIDE_COUNT) % SLIDE_COUNT
    if (target === 1) setSlideTwoReady(true)
    setIndex(target)
  }, [])

  useEffect(() => {
    const id = window.setTimeout(() => setSlideTwoReady(true), 4200)
    return () => window.clearTimeout(id)
  }, [])

  useEffect(() => {
    if (reducedMotion || interacting) return
    timer.current = window.setInterval(() => go(index + 1), AUTOPLAY_MS)
    return () => {
      if (timer.current) window.clearInterval(timer.current)
    }
  }, [index, go, reducedMotion, interacting])

  const slideCls = (i: number) =>
    `hero-slide-crossfade absolute inset-0 ${
      i === index ? 'scale-100 opacity-100' : 'scale-[1.04] opacity-0'
    }`

  return (
    <section
      className="homepage-hero relative h-[88svh] min-h-[540px] w-full overflow-hidden bg-[hsl(var(--blush-soft))]"
      aria-roledescription="carousel"
      aria-label="Featured"
      onMouseEnter={() => setInteracting(true)}
      onMouseLeave={() => setInteracting(false)}
      onFocusCapture={() => setInteracting(true)}
      onBlurCapture={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setInteracting(false)
      }}
    >
      {/* Slide 1 — silk still */}
      <div className={slideCls(0)} aria-hidden={index !== 0}>
        <picture>
          {silk.src===homepageCampaign.images[0].src&&<source
            type="image/webp"
            srcSet="/assets/hero-still-1-768.webp 768w, /assets/hero-still-1-1600.webp 1600w"
            sizes="100vw"
          />}
          <img
            src={silk.src}
            alt={silk.alt}
            width="2048"
            height="1152"
            fetchPriority="high"
            decoding="sync"
            className="hero-slide-img h-full w-full object-cover"
          />
        </picture>
      </div>
      {/* Slide 2 — cream texture still (deferred slightly to protect mobile LCP on Slide 1) */}
      <div className={slideCls(1)} aria-hidden={index !== 1}>
        {slideTwoReady && (
          <picture>
            {texture.src===homepageCampaign.images[1].src&&<source
              type="image/webp"
              srcSet="/assets/hero-still-2-768.webp 768w, /assets/hero-still-2-1600.webp 1600w"
              sizes="100vw"
            />}
            <img
              src={texture.src}
              alt={texture.alt}
              width="2048"
              height="1152"
              loading="lazy"
              fetchPriority="low"
              decoding="async"
              className="hero-slide-img h-full w-full object-cover"
            />
          </picture>
        )}
      </div>
      {/* Slide 3 — preserved pending Codex third-slide option selection */}
      <div className={slideCls(2)} aria-hidden={index !== 2}>
        <div className="silk-motion h-full w-full" />
      </div>

      {/* overlay copy — crossfades with the slide */}
      <div className="hero-copy-stage pointer-events-none absolute inset-0">
        {content.sections.map((copy, i) => (
          <div
            key={i}
            aria-hidden={i !== index}
            className={`hero-copy-crossfade px-6 text-center ${i === index ? 'is-active' : ''}`}
          >
            <p className="text-[11px] tracking-luxe text-[hsl(var(--ink))]">{copy.subheading}</p>
            {i === 0 ? (
              <h1 className="hero-title mt-5 font-display font-light text-balance md:mt-6">
                {copy.heading}
              </h1>
            ) : (
              <p className="hero-title mt-5 font-display font-light text-balance md:mt-6">
                {copy.heading}
              </p>
            )}
            <p className="mx-auto mt-5 max-w-[540px] text-[15px] leading-[1.7] text-[hsl(var(--ink))]/80">{copy.paragraphs.join(' ')}</p>
            <div className={`mt-8 flex flex-col items-center justify-center gap-4 sm:flex-row md:mt-9 ${i === index ? 'pointer-events-auto' : 'pointer-events-none'}`}>
              <Link
                to="/shop"
                tabIndex={i === index ? 0 : -1}
                className="store-campaign-cta bg-[hsl(var(--ink))] px-10 py-4 text-[11px] tracking-luxe-sm text-white"
              >
                DISCOVER THE COLLECTION
              </Link>
              <Link
                to="/our-philosophy"
                tabIndex={i === index ? 0 : -1}
                className="border border-[hsl(var(--ink))] bg-white/55 px-10 py-4 text-[11px] tracking-luxe-sm backdrop-blur-sm transition-colors duration-300 hover:bg-[hsl(var(--ink))] hover:text-white"
              >
                OUR PHILOSOPHY
              </Link>
            </div>
          </div>
        ))}
      </div>

      {/* controls */}
      <div className="absolute bottom-8 left-1/2 flex -translate-x-1/2 items-center gap-6">
        <button
          type="button"
          aria-label="Previous slide"
          onClick={() => go(index - 1)}
          className="inline-flex h-10 w-10 items-center justify-center transition-opacity duration-300 hover:opacity-50"
        >
          <ArrowLeft className="h-4 w-4" strokeWidth={1.25} />
        </button>
        <div className="flex items-center gap-3" role="tablist" aria-label="Slides">
          {Array.from({ length: SLIDE_COUNT }).map((_, i) => (
            <button
              key={i}
              type="button"
              role="tab"
              aria-selected={i === index}
              aria-label={`Slide ${i + 1}`}
              onClick={() => go(i)}
              className={`h-[3px] transition-all duration-500 ${i === index ? 'w-10 bg-[hsl(var(--ink))]' : 'w-5 bg-[hsl(var(--ink))]/25 hover:bg-[hsl(var(--ink))]/50'}`}
            />
          ))}
        </div>
        <button
          type="button"
          aria-label="Next slide"
          onClick={() => go(index + 1)}
          className="inline-flex h-10 w-10 items-center justify-center transition-opacity duration-300 hover:opacity-50"
        >
          <ArrowRight className="h-4 w-4" strokeWidth={1.25} />
        </button>
      </div>
    </section>
  )
}

export default function Home() {
  const { productFor, currency } = useCart();
  return (
    <div>
      <HeroSlider />

      {/* Section 2 — Introducing SHENERIO */}
      <section className="mx-auto max-w-[1400px] px-6 py-20 md:px-10 md:py-28">
        <div className="grid items-center gap-10 md:grid-cols-12 md:gap-12">
          <Reveal className="md:col-span-5">
            <p className="text-[11px] tracking-luxe-sm text-[hsl(var(--ink-soft))]">INTRODUCING SHENERIO</p>
            <h2 className="section-title mt-5 text-balance">
              A house built around the art of ritual
            </h2>
          </Reveal>
          <Reveal className="md:col-span-6 md:col-start-7" delay={120}>
            <p className="max-w-xl text-[15px] leading-[1.7] text-[hsl(var(--ink-soft))]">
              SHENERIO represents a contemporary vision of luxury skincare. Founded in London, our brand brings
              together an appreciation for modern beauty, thoughtful ingredient selection and the formulation
              innovation of South Korea.
            </p>
            <p className="mt-5 max-w-xl text-[15px] leading-[1.7] text-[hsl(var(--ink-soft))]">
              We believe skincare should be considered in every detail — from the ingredients within each
              formulation to the experience of incorporating it into your daily ritual.
            </p>
            <Link
              to="/our-story"
              className="mt-8 inline-block text-[11px] tracking-luxe-sm underline underline-offset-8 transition-opacity duration-300 hover:opacity-50"
            >
              DISCOVER OUR HOUSE
            </Link>
          </Reveal>
        </div>
      </section>

      {/* Section 3 — The Lumiclear Collection (Product Discovery & Shopping) */}
      <section className="bg-[hsl(var(--blush-soft))]">
        <div className="mx-auto max-w-[1400px] px-6 py-20 md:px-10 md:py-28">
          <Reveal className="text-center">
            <p className="text-[11px] tracking-luxe-sm text-[hsl(var(--ink-soft))]">THE COLLECTION</p>
            <h2 className="section-title mt-5">The Lumiclear Collection</h2>
            <p className="mt-4 text-[15px] leading-[1.7] text-[hsl(var(--ink-soft))]">A considered approach to everyday radiance.</p>
          </Reveal>
          <div className="mt-14 grid gap-10 md:grid-cols-2 md:gap-14">
            {products.map((p, i) => (
              <Reveal key={p.id} delay={i * 120}>
                <Link to={`/product/${p.slug}`} className="group block focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[hsl(var(--ink))]">
                  <ProductImageHover name={p.name} image={p.image} alternateImage={p.lifestyleImage} />
                  <div className="mt-6 flex items-baseline justify-between gap-4">
                    <div>
                      <h3 className="font-display text-[26px] font-light leading-[1.2]">{p.name}</h3>
                      <p className="mt-1.5 text-[13px] leading-relaxed text-[hsl(var(--ink-soft))]">{p.descriptor}</p>
                    </div>
                    <span className="shrink-0 font-display text-xl font-light">{formatPrice(productFor(p.id)?.price ?? null, currency)}</span>
                  </div>
                  <span className="mt-4 inline-block text-[11px] tracking-luxe-sm underline underline-offset-8 decoration-[hsl(var(--border))] transition-opacity duration-300 group-hover:opacity-50">
                    DISCOVER THE {p.id === 'serum' ? 'SERUM' : 'CREAM'}
                  </span>
                </Link>
                <AddToBagButton productId={p.id} className="mt-6 text-[11px] underline underline-offset-8 disabled:opacity-50"/>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* Section 4 — Video band: Skincare you can feel */}
      <HomeVideoBand
        film={textureFilm}
        eyebrow="THE SENSORY EXPERIENCE"
        title="Skincare you can feel"
      />

      {/* Section 5 — Formulation and Ingredients */}
      <HomeFormulation />
      <FormulationNote />

      {/* Section 6 — London × South Korea */}
      <section className="home-deferred-section border-y border-[hsl(var(--border))] bg-[hsl(var(--blush-soft))]/35">
        <div className="mx-auto max-w-[1040px] px-6 py-16 text-center md:px-10 md:py-24">
          <Reveal>
            <p className="text-[11px] tracking-luxe-sm text-[hsl(var(--ink-soft))]">A LONDON VISION. SOUTH KOREAN FORMULATION.</p>
            <h2 className="section-title mx-auto mt-5 max-w-[20ch] text-balance">
              Where London refinement meets Korean innovation
            </h2>
            <p className="mx-auto mt-5 max-w-2xl text-[15px] leading-[1.7] text-[hsl(var(--ink-soft))]">
              SHENERIO was founded in London with a vision to create a distinctive expression of modern luxury
              skincare. Our products are formulated and manufactured in South Korea — a country recognised for its
              significant contribution to contemporary skincare.
            </p>
            <div className="house-perspectives" aria-label="London and South Korea">
              <figure><div><img src="/assets/home-london-1000.webp" alt="Regent Street architecture in London, where SHENERIO was founded." width="1000" height="667" loading="lazy" decoding="async" /></div><figcaption>London <span>Our founding perspective</span></figcaption></figure>
              <figure><div><img src="/assets/home-seoul-1000.webp" alt="Traditional hanok architecture in Seoul; cultural context, not SHENERIO facilities." width="1000" height="667" loading="lazy" decoding="async" /></div><figcaption>South Korea <span>Our formulation connection</span></figcaption></figure>
            </div>
            <div className="mx-auto mt-10 grid max-w-[780px] gap-6 border-t border-[hsl(var(--border))] pt-8 text-left sm:grid-cols-2 sm:gap-10">
              <div>
                <p className="text-[10px] tracking-luxe-sm text-[hsl(var(--ink-soft))]">LONDON, UNITED KINGDOM</p>
                <p className="mt-2 font-display text-[22px] font-light leading-snug">Editorial restraint &amp; contemporary design</p>
                <p className="mt-2 text-[14px] leading-[1.65] text-[hsl(var(--ink-soft))]">
                  Conceived as a calm, considered skincare house where every detail is intentional.
                </p>
              </div>
              <div className="sm:border-l sm:border-[hsl(var(--border))] sm:pl-10">
                <p className="text-[10px] tracking-luxe-sm text-[hsl(var(--ink-soft))]">SOUTH KOREA</p>
                <p className="mt-2 font-display text-[22px] font-light leading-snug">Formulation craft &amp; skincare innovation</p>
                <p className="mt-2 text-[14px] leading-[1.65] text-[hsl(var(--ink-soft))]">
                  Formulated and manufactured with respect for modern Korean texture and ingredient expertise.
                </p>
              </div>
            </div>
            <Link
              to="/our-philosophy"
              className="mt-9 inline-block text-[11px] tracking-luxe-sm underline underline-offset-8 transition-opacity duration-300 hover:opacity-50"
            >
              OUR PHILOSOPHY
            </Link>
          </Reveal>
        </div>
      </section>

      {/* Section 7 — The SHENERIO Ritual (How the two steps layer together) */}
      <section className="home-deferred-section mx-auto max-w-[1400px] px-6 py-20 md:px-10 md:py-28">
        <Reveal className="text-center">
          <p className="text-[11px] tracking-luxe-sm text-[hsl(var(--ink-soft))]">THE SHENERIO RITUAL</p>
          <h2 className="section-title mt-5">Make everyday care a ritual</h2>
          <p className="mx-auto mt-4 max-w-xl text-[15px] leading-[1.7] text-[hsl(var(--ink-soft))]">
            Two complementary steps designed to layer seamlessly together — morning and evening.
          </p>
        </Reveal>
        <div className="mt-14 grid gap-10 md:grid-cols-2 md:gap-14">
          {RITUAL_STEPS.map(({ step, timing, p, webp, guide }, i) => (
            <Reveal key={p.id} delay={i * 120}>
              <Link to="/the-ritual" className="group block focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[hsl(var(--ink))]">
                <div className="overflow-hidden bg-[hsl(var(--blush-soft))]">
                  <picture>
                    <source type="image/webp" srcSet={webp} />
                    <img
                      src={p.lifestyleImage}
                      alt={`${p.name} — ${step.toLowerCase()} step in the daily ritual`}
                      width="1536"
                      height="1024"
                      className="aspect-[4/3] w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.03]"
                      loading="lazy"
                      decoding="async"
                    />
                  </picture>
                </div>
                <div className="mt-6 flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-[11px] tracking-luxe-sm text-[hsl(var(--ink))]">{step}</p>
                  <p className="text-[10px] tracking-luxe-sm text-[hsl(var(--ink-soft))]">{timing}</p>
                </div>
                <h3 className="mt-2 font-display text-[26px] font-light leading-[1.2]">{p.name}</h3>
                <p className="mt-2.5 max-w-lg text-[14px] leading-[1.7] text-[hsl(var(--ink-soft))]">{guide}</p>
              </Link>
            </Reveal>
          ))}
        </div>
        <Reveal className="mt-12 text-center">
          <p className="text-[15px] text-[hsl(var(--ink-soft))]">Two considered essentials. One elevated skincare ritual.</p>
          <Link
            to="/the-ritual"
            className="mt-5 inline-block text-[11px] tracking-luxe-sm underline underline-offset-8 transition-opacity duration-300 hover:opacity-50"
          >
            DISCOVER THE RITUAL
          </Link>
        </Reveal>
      </section>

      {/* Section 8 — Video band: Luxury in every detail */}


      {/* Section 9 — The Journal */}
      <section className="home-deferred-section bg-[hsl(var(--blush-soft))]">
        <div className="mx-auto max-w-[1400px] px-6 py-20 md:px-10 md:py-28">
          <div className="grid items-center gap-10 md:grid-cols-12">
            <Reveal className="md:col-span-5">
              <p className="text-[11px] tracking-luxe-sm text-[hsl(var(--ink-soft))]">THE JOURNAL</p>
              <h2 className="section-title mt-5 text-balance">
                A considered perspective on skincare
              </h2>
              <Link
                to="/journal"
                className="mt-7 inline-block text-[11px] tracking-luxe-sm underline underline-offset-8 transition-opacity duration-300 hover:opacity-50"
              >
                EXPLORE THE JOURNAL
              </Link>
            </Reveal>
            <Reveal className="md:col-span-6 md:col-start-7" delay={120}>
              <Link to="/journal" className="group block bg-white p-8 md:p-12 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[hsl(var(--ink))]">
                <p className="text-[11px] tracking-luxe-sm text-[hsl(var(--ink-soft))]">FEATURED</p>
                <h3 className="mt-4 font-display text-[28px] font-light leading-snug transition-opacity duration-300 group-hover:opacity-60 md:text-[32px]">
                  Niacinamide: an essential ingredient in modern skincare
                </h3>
                <p className="mt-4 text-[15px] leading-[1.7] text-[hsl(var(--ink-soft))]">
                  Niacinamide, also known as vitamin B3, is one of the most widely recognised ingredients in
                  contemporary skincare. Explore its role as a skin-conditioning ingredient.
                </p>
              </Link>
            </Reveal>
          </div>
        </div>
      </section>

      {/* Section 10 — Skincare Stories and approved customer experiences */}
      <HomeCustomerExperiences />

      {/* Section 11 — Before & After (conditional; immediately above Newsletter when published) */}
      <HomeBeforeAfter />

      {/* Section 12 — Newsletter & Membership */}
      <NewsletterSection />

      {/* Section 13 — Closing CTA */}
      <section className="home-deferred-section border-t border-[hsl(var(--border))]">
        <div className="mx-auto max-w-[820px] px-6 py-16 text-center md:py-24">
          <Reveal>
            <h2 className="font-display text-[32px] font-light leading-[1.15] md:text-[42px]">SHENERIO. The art of elevated skincare.</h2>
            <p className="mx-auto mt-5 max-w-lg text-[15px] leading-[1.7] text-[hsl(var(--ink-soft))]">
              Thoughtful formulation. Contemporary luxury. A more considered skincare ritual.
            </p>
            <Link
              to="/shop"
              className="mt-8 inline-block bg-[hsl(var(--ink))] px-10 py-4 text-[11px] tracking-luxe-sm text-white transition-opacity duration-300 hover:opacity-80"
            >
              DISCOVER SHENERIO
            </Link>
          </Reveal>
        </div>
      </section>
    </div>
  )
}

export function NewsletterSection() {return <HouseNewsletter/>}
