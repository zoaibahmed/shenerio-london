import AddToBagButton from '@/components/AddToBagButton'
import { Link } from 'react-router'
import Reveal from '@/components/Reveal'
import ProductImageHover from '@/components/ProductImageHover'
import { formatPrice } from '@/data/products'
import { productDetails } from '@/data/productDetails'
import { useCart } from '@/context/CartContext'

export default function Shop() {
  const { catalogue: products } = useCart()

  return (
    <div className="pt-[100px] md:pt-[116px]">
      <header className="mx-auto max-w-[1400px] px-6 pb-4 pt-14 text-center md:px-10 md:pt-20">
        <p className="text-[11px] tracking-luxe-sm text-[hsl(var(--ink-soft))]">THE COLLECTION</p>
        <h1 className="mx-auto mt-5 max-w-[18ch] font-display text-[44px] font-light leading-[1.12] md:text-[56px] text-balance">Discover the world of SHENERIO</h1>
        <p className="mx-auto mt-6 max-w-2xl text-[15px] leading-[1.7] text-[hsl(var(--ink-soft))]">
          Our inaugural collection brings together two complementary formulations, created to become part of a
          considered daily skincare ritual.
        </p>
      </header>

      <section className="mx-auto max-w-[1200px] px-6 py-12 md:px-10 md:py-16">
        <div className="grid gap-12 md:grid-cols-2 md:gap-16">
          {products.map((p, i) => (
            <Reveal key={p.id} delay={i * 120} className="h-full">
              <article className="group flex h-full flex-col">
                <Link to={`/product/${p.slug}`} className="block focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[hsl(var(--ink))]">
                  <ProductImageHover name={p.name} image={p.image} alternateImage={p.lifestyleImage} eager={i === 0} />
                </Link>
                <div className="mt-7 flex flex-1 flex-col text-center">
                  <h2 className="font-display text-3xl font-light leading-[1.2]">{p.name}</h2>
                  <p className="mt-2 text-[12px] tracking-luxe-sm text-[hsl(var(--ink-soft))]">{p.slug==='lumiclear-target-serum'?productDetails.serum.tagline:p.slug==='lumiclear-radiance-cream'?productDetails.cream.tagline:p.tagline}</p>
                  <p className="mx-auto mt-4 max-w-md text-[15px] leading-[1.7] text-[hsl(var(--ink-soft))]">
                    {p.shortDescription}
                  </p>
                  <div className="mt-auto pt-6">
                    <p className="font-display text-2xl font-light">{formatPrice(p.price, p.currency)}</p>
                    <div className="mt-6 flex justify-center gap-3">
                      <AddToBagButton productId={p.id} className="bg-[hsl(var(--ink))] px-8 py-3.5 text-[11px] tracking-luxe-sm text-white transition-opacity duration-300 hover:opacity-80 disabled:opacity-50"/>
                      <Link
                        to={`/product/${p.slug}`}
                        className="border border-[hsl(var(--ink))] px-8 py-3.5 text-[11px] tracking-luxe-sm transition-colors duration-300 hover:bg-[hsl(var(--ink))] hover:text-white"
                      >
                        DISCOVER
                      </Link>
                    </div>
                  </div>
                </div>
              </article>
            </Reveal>
          ))}
        </div>
        <Reveal className="mt-20 text-center">
          <p className="font-display text-2xl font-light text-[hsl(var(--ink-soft))]">
            The beginning of a considered approach to modern skincare.
          </p>
        </Reveal>
      </section>
    </div>
  )
}
