import { Link } from 'react-router'
import { useCart } from '@/context/CartContext';
import { products as editorialProducts, formatPrice } from '@/data/products'
import { useNearbyMedia } from '@/lib/useNearbyMedia'

export function HomeIntroduction() {
  return <section className="home-introduction home-shell" aria-labelledby="home-house-title" data-home-reveal>
    <div className="home-house-heading"><p className="home-kicker">Introducing SHENERIO</p><h2 id="home-house-title">A house built around<br />the art of skincare.</h2></div>
    <div className="home-house-composition">
      <figure className="home-house-portrait"><img src="/assets/house-skin-study-1200.webp" srcSet="/assets/house-skin-study-640.webp 640w, /assets/house-skin-study-1200.webp 1200w" sizes="(max-width:767px) 100vw, 57vw" alt="A quiet, natural-skin portrait with soft light falling across the face and shoulder." width="1200" height="1800" loading="lazy" decoding="async" /><figcaption>The pleasure of considered care.</figcaption></figure>
      <div className="home-house-reading"><p>SHENERIO represents a contemporary vision of luxury skincare. Founded in London, our brand brings together thoughtful ingredient selection and the formulation innovation of South Korea.</p><p>We believe skincare should be considered in every detail, including its place in your daily ritual.</p><Link to="/our-philosophy" className="home-text-link">Discover our House <span aria-hidden="true">↗</span></Link></div>
      <span className="home-house-signature" aria-hidden="true">Light. Texture. Ritual.</span>
    </div>
  </section>
}

export function HomeCollection() {
  const { ref, nearby } = useNearbyMedia();
  const { productFor, currency } = useCart();
  const products = editorialProducts.map(product => {
    const local = productFor(product.id);
    return { ...product, price: local ? local.price : currency === 'GBP' ? product.price : null, currency };
  });
  return <section ref={ref} className="home-collection" id="collection" aria-labelledby="home-collection-title">
    <div className="home-shell"><div className="home-section-heading"><div><p className="home-kicker">The inaugural collection</p><h2 id="home-collection-title">LUMICLEAR.<br />Two expressions of care.</h2></div><p>A fluid serum.<br />A nourishing cream.<br />One considered daily ritual.</p></div>
      <div className="home-product-pair">{products.map((product,index) => <article className={`home-product home-product-${index}`} key={product.id}>
        <Link className="home-product-image" to={`/product/${product.slug}`} aria-label={`${index?'Nourish.':'Treat.'} LUMICLEAR / 0${index+1}. Discover ${product.name}, ${formatPrice(product.price, product.currency)}`}>
          <div className={`home-product-setting home-product-setting--${product.id}`} aria-hidden="true"><span className="home-product-plinth" /><span className="home-product-shadow" /><img className={`home-official-pack home-official-pack--${product.id}`} src={`/assets/hero-${product.id}-pack.webp`} alt="" width={index?1148:634} height={index?1100:1726} loading="lazy" /></div>
          <img decoding="async" className="home-product-alternate" onLoad={event=>{event.currentTarget.dataset.ready='true'}} src={product.lifestyleImage} alt={`${product.name} in its supplied pink packaging, in an illustrative editorial setting.`} width="1400" height="1200" loading={nearby?'eager':'lazy'} />
          <span className="home-product-gesture" aria-hidden="true">{index?'Nourish.':'Treat.'}</span><span className="home-product-image-caption">LUMICLEAR / 0{index+1}<span aria-hidden="true">↗</span></span>
        </Link>
        <div className="home-product-caption"><div><p className="home-kicker">0{index+1} / {index?'Nourish':'Treat'}</p><h3><Link to={`/product/${product.slug}`}>{product.name}</Link></h3><p>{index?'A moisturising cream to follow your serum.':'A lightweight serum for your daily skincare routine.'}</p></div><span>{formatPrice(product.price, product.currency)}{product.price !== null && <small>{product.currency}</small>}</span></div>
        <Link className="home-text-link" to={`/product/${product.slug}`}>Discover the {index?'cream':'serum'} <span aria-hidden="true">↗</span></Link>
      </article>)}</div>
    </div>
  </section>
}

export function HomeOrigins() {
  return <section className="home-origins home-shell" aria-labelledby="home-origins-title">
    <div className="home-section-heading"><div><p className="home-kicker">Two perspectives. One House.</p><h2 id="home-origins-title">A London vision.<br />South Korean expertise.</h2></div></div>
    <div className="home-origin-composition" data-home-reveal>
      <figure className="home-origin-london"><div><img src="/assets/home-london-1400.webp" srcSet="/assets/home-london-640.webp 640w, /assets/home-london-1000.webp 1000w, /assets/home-london-1400.webp 1400w" sizes="(max-width:767px) 100vw, 62vw" alt="The curved stone façades of Regent Street in London, photographed from a quiet street." width="1600" height="1067" loading="lazy" decoding="async" /></div><figcaption><span>London.<small>Where our vision began.</small></span><a href="https://www.pexels.com/photo/photo-of-an-empty-road-between-old-buildings-5461555/">Amelia Hallsworth / Pexels</a></figcaption></figure>
      <p className="home-origin-connection">Founded in London.<br />Formulated and manufactured<br />in South Korea.</p>
      <figure className="home-origin-seoul"><div><img src="/assets/home-seoul-1000.webp" srcSet="/assets/home-seoul-640.webp 640w, /assets/home-seoul-1000.webp 1000w, /assets/home-seoul-1400.webp 1400w" sizes="(max-width:767px) 75vw, 38vw" alt="Traditional hanok houses in Bukchon, Seoul, with the contemporary city beyond. Cultural context, not SHENERIO facilities." width="1600" height="1067" loading="lazy" decoding="async" /></div><figcaption><span>South Korea.<small>A perspective on considered materials.</small></span><a href="https://unsplash.com/photos/narrow-street-lined-with-traditional-korean-houses-modern-city-beyond-1s3LUJnSAC8">Hongbin / Unsplash</a></figcaption></figure>
    </div>
    <div className="home-origin-ending"><p>Our London-founded identity and South Korean formulation connection shape a contemporary approach to everyday skincare.</p><Link className="home-text-link" to="/our-philosophy">Our philosophy <span aria-hidden="true">↗</span></Link></div>
  </section>
}
