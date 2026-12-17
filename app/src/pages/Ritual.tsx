import { useCart } from '@/context/CartContext';
import HomeVideoBand from '@/components/HomeVideoBand'
import { detailFilm } from '@/data/homepage'
import { Link } from 'react-router'
import Reveal from '@/components/Reveal'
import { products, formatPrice } from '@/data/products'

type StepItem = {
  step: string
  title: string
  text: string
  note?: string
  productSlug?: string
  productName?: string
}

const MORNING: StepItem[] = [
  {
    step: 'STEP 01',
    title: 'Cleanse',
    text: 'Begin with a suitable facial cleanser to prepare your skin for the steps that follow.',
    note: 'Use your own suitable cleanser; not a SHENERIO product.',
  },
  {
    step: 'STEP 02',
    title: 'Treat',
    text: 'Apply Lumiclear Target Serum to clean skin.',
    productSlug: 'lumiclear-target-serum',
    productName: 'Lumiclear Target Serum',
  },
  {
    step: 'STEP 03',
    title: 'Moisturise',
    text: 'Follow once the serum has settled with Lumiclear Radiance Cream as the nourishing, moisturising step of your routine.',
    productSlug: 'lumiclear-radiance-cream',
    productName: 'Lumiclear Radiance Cream',
  },
  {
    step: 'STEP 04',
    title: 'Protect',
    text: 'Complete your morning routine with a suitable broad-spectrum sunscreen.',
    note: 'Use your own suitable sunscreen; not a SHENERIO product.',
  },
  {
    step: 'STEP 05',
    title: 'Your makeup routine',
    text: 'Allow your skincare to settle comfortably before applying your preferred makeup products.',
    note: 'Optional step.',
  },
]

const EVENING: StepItem[] = [
  {
    step: 'STEP 01',
    title: 'Cleanse',
    text: 'Remove daily impurities and prepare your skin for the evening ritual.',
    note: 'Use your own suitable cleanser; not a SHENERIO product.',
  },
  {
    step: 'STEP 02',
    title: 'Treat',
    text: 'Apply an appropriate amount of Lumiclear Target Serum evenly over clean face and neck, allowing it to settle.',
    productSlug: 'lumiclear-target-serum',
    productName: 'Lumiclear Target Serum',
  },
  {
    step: 'STEP 03',
    title: 'Nourish',
    text: 'Follow with Lumiclear Radiance Cream, gently massaging over the face and neck as the moisturising step of your evening routine.',
    productSlug: 'lumiclear-radiance-cream',
    productName: 'Lumiclear Radiance Cream',
  },
]

const RITUAL_CARDS = [
  {
    step: 'STEP 01 — TREAT',
    webp: '/assets/home-serum-lifestyle-960.webp',
    caption: 'Lightweight hydration applied onto freshly cleansed skin.',
    p: products[0],
  },
  {
    step: 'STEP 02 — NOURISH',
    webp: '/assets/home-cream-lifestyle-960.webp',
    caption: 'Nourishing moisture layered once the serum has settled.',
    p: products[1],
  },
]

function RitualBlock({ title, subtitle, steps }: { title: string; subtitle: string; steps: StepItem[] }) {
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[12px] tracking-luxe-sm text-[hsl(var(--ink))]">{title}</h2>
        <p className="text-[12px] text-[hsl(var(--ink-soft))]">{subtitle}</p>
      </div>
      <div className="mt-6 space-y-0 divide-y divide-[hsl(var(--border))] border-y border-[hsl(var(--border))]">
        {steps.map((s) => (
          <div key={s.step} className="grid gap-2 py-5 md:grid-cols-12 md:items-baseline">
            <span className="text-[11px] tracking-luxe-sm text-[hsl(var(--ink-soft))] md:col-span-3 md:pt-1">{s.step}</span>
            <h3 className="font-display text-2xl font-light md:col-span-3">{s.title}</h3>
            <div className="md:col-span-6">
              <p className="text-[15px] leading-[1.7] text-[hsl(var(--ink-soft))]">{s.text}</p>
              {s.productSlug && s.productName && (
                <Link
                  to={`/product/${s.productSlug}`}
                  className="mt-2.5 inline-block text-[11px] tracking-luxe-sm text-[hsl(var(--ink))] underline underline-offset-4 transition-opacity duration-200 hover:opacity-55"
                >
                  VIEW {s.productName.toUpperCase()}
                </Link>
              )}
              {s.note && (
                <p className="mt-2 text-[12px] text-[hsl(var(--ink-soft))]">{s.note}</p>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export default function Ritual() {
  const { productFor, currency } = useCart();
  return (
    <div className="pt-[100px] md:pt-[116px]">
      <header className="mx-auto max-w-[900px] px-6 py-16 text-center md:py-24">
        <p className="text-[11px] tracking-luxe-sm text-[hsl(var(--ink-soft))]">THE RITUAL</p>
        <h1 className="mt-5 font-display text-[44px] font-light leading-[1.12] md:text-[56px] text-balance">
          A more considered approach to everyday care
        </h1>
        <p className="mx-auto mt-6 max-w-2xl text-[15px] leading-[1.7] text-[hsl(var(--ink-soft))]">
          A skincare routine should be easy to understand and enjoyable to maintain. The Lumiclear collection
          introduces two complementary formulations designed to work together within your daily ritual.
        </p>
      </header>

      <section className="mx-auto max-w-[1100px] space-y-16 px-6 pb-20 md:pb-28">
        <Reveal>
          <RitualBlock title="MORNING RITUAL" subtitle="Prepare · Treat · Moisturise · Protect" steps={MORNING} />
        </Reveal>
        <Reveal>
          <RitualBlock title="EVENING RITUAL" subtitle="Cleanse · Treat · Nourish" steps={EVENING} />
        </Reveal>

        <Reveal>
          <div className="bg-[hsl(var(--blush-soft))] p-8 text-center md:p-12">
            <p className="mx-auto max-w-xl font-display text-2xl font-light leading-relaxed md:text-[28px]">
              Two carefully selected essentials can form the foundation of a considered daily skincare ritual.
            </p>
            <p className="mt-4 text-[11px] tracking-luxe-sm text-[hsl(var(--ink-soft))]">
              SHENERIO. THE ART OF EVERYDAY RITUALS.
            </p>
          </div>
        </Reveal>

        <div className="grid gap-10 md:grid-cols-2">
          {RITUAL_CARDS.map(({ step, webp, caption, p }, i) => (
            <Reveal key={p.id} delay={i * 120}>
              <Link to={`/product/${p.slug}`} className="group block focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[hsl(var(--ink))]">
                <div className="overflow-hidden bg-[hsl(var(--blush-soft))]">
                  <picture>
                    <source type="image/webp" srcSet={webp} />
                    <img
                      src={p.lifestyleImage}
                      alt={`${p.name} — ${step.toLowerCase()}`}
                      width="1536"
                      height="1024"
                      className="aspect-[3/2] w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.03]"
                      loading="lazy"
                      decoding="async"
                    />
                  </picture>
                </div>
                <p className="mt-5 text-[10px] tracking-luxe-sm text-[hsl(var(--ink-soft))]">{step}</p>
                <div className="mt-1.5 flex items-baseline justify-between gap-4">
                  <h3 className="font-display text-2xl font-light">{p.name}</h3>
                  <span className="text-sm text-[hsl(var(--ink-soft))]">{formatPrice(productFor(p.id)?.price ?? null, currency)}</span>
                </div>
                <p className="mt-2 text-[13px] leading-relaxed text-[hsl(var(--ink-soft))]">{caption}</p>
              </Link>
            </Reveal>
          ))}
        </div>
      </section>
      <HomeVideoBand film={detailFilm} eyebrow="A STUDY IN CARE" title="The texture of everyday care" />
    </div>
  )
}
