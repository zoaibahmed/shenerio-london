import AddToBagButton from '@/components/AddToBagButton'
import HomeVideoBand from '@/components/HomeVideoBand'
import { textureFilm, detailFilm, privateReview } from '@/data/homepage'
import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { Minus, Plus } from 'lucide-react'
import { products, formatPrice } from '@/data/products'
import { productDetails, productPublication, type ProductId } from '@/data/productDetails'
import { sourceFormulas } from '@/data/formulaSource'
import { useCart } from '@/context/CartContext'
import { HouseAccordion } from '@/components/HouseAccordion'
import ProductIngredients from '@/components/ProductIngredients'
import './EditorialPages.css'
import './CustomerPages.css'
import './Product.css'

function ProductExperience({ id }: { id: ProductId }) {
  const baseProduct=products.find(item=>item.id===id)!, detail=productDetails[id]
  const { productFor, currency } = useCart();
  const pairedProduct = products.find(item => item.id !== id)!;
  const product = productFor(baseProduct.id) || { ...baseProduct, price: currency === 'BDT' ? null : baseProduct.price, currency };
  const other = productFor(pairedProduct.id) || { ...pairedProduct, price: currency === 'BDT' ? null : pairedProduct.price, currency };
  const [selected, setSelected] = useState(0), [quantity, setQuantity] = useState(1), [busy, setBusy] = useState(false)
  const images = useRef<(HTMLImageElement|null)[]>([]), request = useRef(0)
  const gallery = [
    { label: 'The product', src: product.image===baseProduct.image?`/assets/hero-${id}-pack.webp`:product.image, alt: `${product.name} in the supplied pink glass and silver packaging.`, type:product.image===baseProduct.image?'pack':'lifestyle' },
    { label: 'Editorial still life', src:product.lifestyleImage, alt:`The supplied ${product.name} packaging in an illustrative editorial setting.`, type:'lifestyle' },
    { label: 'Texture study', src:detail.textureImage, alt:detail.textureAlt, type:'texture' },
  ]
  useEffect(() => () => { request.current++ }, [])
  async function choose(index: number) { const token=++request.current; setBusy(true); const image=images.current[index]; if(image){image.loading='eager';await image.decode().catch(()=>{})}if(token===request.current){setSelected(index);setBusy(false)} }
  return <div className={`editorial-page pdp-page pdp-${id}`}>
    <nav className="pdp-breadcrumb editorial-shell" aria-label="Breadcrumb"><Link to="/">Home</Link><span>/</span><Link to="/shop">LUMICLEAR</Link><span>/</span><span>{id==='serum'?'Target Serum':'Radiance Cream'}</span></nav>
    <section className="pdp-opening editorial-shell">
      <div className="pdp-gallery" role="group" aria-label={`${product.name} gallery`}><div className="pdp-gallery-stage" aria-busy={busy} data-selected={selected}>
        {gallery.map((item,index)=><figure key={item.label} className={`pdp-gallery-frame pdp-gallery-${item.type}`} data-active={selected===index} aria-hidden={selected!==index}><img ref={node=>{images.current[index]=node}} src={item.src} alt={item.alt} width="1200" height="1400" loading={index===0?'eager':'lazy'} fetchPriority={index===0?'high':'low'} onError={event=>{if(!event.currentTarget.dataset.fallback){event.currentTarget.dataset.fallback='true';event.currentTarget.src=product.image}}} /><figcaption>{item.label}{index>0?' · illustrative photography':''}</figcaption></figure>)}
        <span className="pdp-gallery-step" aria-hidden="true">{id==='serum'?'Treat.':'Nourish.'}</span>
      </div><div className="pdp-thumbnails" role="group" aria-label="Choose product photograph">{gallery.map((item,index)=><button type="button" key={item.label} aria-label={`View ${item.label.toLowerCase()}`} aria-pressed={selected===index} onClick={()=>void choose(index)} onKeyDown={event=>{if(['ArrowRight','ArrowLeft','Home','End'].includes(event.key)){event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?gallery.length-1:(index+(event.key==='ArrowRight'?1:gallery.length-1))%gallery.length;void choose(next);const group=event.currentTarget.parentElement;group?.querySelectorAll('button')[next]?.focus()}}}><img src={item.type==='pack'?product.image:item.src} alt="" loading="lazy" width="120" height="100" /><span>{item.label}</span></button>)}</div><p className="pdp-note">Supplied SHENERIO packaging. Supporting texture and setting images are illustrative.</p></div>
      <div className="pdp-purchase"><p className="editorial-kicker">LUMICLEAR / {id==='serum'?'01 Treat':'02 Nourish'}</p><h1>{product.name}</h1><p className="pdp-tagline">{detail.tagline}</p><div className="pdp-price"><span>{formatPrice(product.price, product.currency)} {product.price !== null && <small>{product.currency ?? "GBP"}</small>}</span><span>{detail.size}<small>Supplied packaging · final approval pending</small></span></div><p className="pdp-character">{detail.character}</p>
        <div className="pdp-purchase-controls"><div className="pdp-quantity" role="group" aria-label="Product quantity"><button type="button" aria-label="Decrease quantity" disabled={quantity===1} onClick={()=>setQuantity(value=>Math.max(1,value-1))}><Minus size={16} strokeWidth={1.3} /></button><output aria-live="polite" aria-label="Quantity">{quantity}</output><button type="button" aria-label="Increase quantity" disabled={quantity===99} onClick={()=>setQuantity(value=>Math.min(99,value+1))}><Plus size={16} strokeWidth={1.3} /></button></div><AddToBagButton productId={id} quantity={quantity} className="editorial-button"/></div><p className="pdp-note">Stock is checked by our shopping service. Sandbox checkout only; no real payment is taken.</p>
        <div className="pdp-care-links"><Link to="/faq#shipping">Delivery information</Link><Link to="/faq#returns">Returns information</Link></div>
        <h2 className="sr-only">Product information</h2>
        <HouseAccordion label="Product information" items={[
          { id:'description',title:'Product Description',content:<><div className="pdp-description">{(product.description[0]?product.description:detail.description).map(paragraph=><p key={paragraph}>{paragraph}</p>)}</div><div className="pdp-description-film"><HomeVideoBand film={id==='serum'?textureFilm:detailFilm} eyebrow="TEXTURE STUDY" title={id==='serum'?'A fluid touch':'A comforting texture'} /></div><h3 className="pdp-small-heading">Texture and experience</h3><p>{detail.texture}</p>{privateReview&&<div className="pdp-review-copy"><p className="pdp-note">Private source wording · claims, suitability and makeup compatibility await approval.</p>{detail.reviewCopy.map(paragraph=><p key={paragraph}>{paragraph}</p>)}</div>}</> },
          { id:'use',title:'How to Use',content:<><ol className="pdp-directions">{detail.directions.map((step,index)=><li key={step}><span>{String(index+1).padStart(2,'0')}</span><p>{step}</p></li>)}</ol><p className="pdp-note">Follow the final product packaging directions. For morning routines, complete your skincare routine with a suitable broad-spectrum sunscreen. Cleanser and sunscreen are not SHENERIO products.</p><p className="pdp-note">Review the full ingredient list and patch test before first use. Individual skin responses vary.</p></> },
          { id:'ingredients',title:'Key Ingredients',content:<ProductIngredients productId={id} /> },
          { id:'inci',title:'Full Ingredients List',content:<>{productPublication.manufacturerInciApproved && <p>{sourceFormulas[id].join(', ')}.</p>}<p className="pdp-note">Refer to the product packaging for the full ingredient list.</p></> },
        ]} />
      </div>
    </section>
    <section className="pdp-pairing editorial-shell"><div><p className="editorial-kicker">Complete your ritual</p><h2>{id==='serum'?'Next, nourish.':'Begin with treat.'}</h2><p>{id==='serum'?'Follow Target Serum with Radiance Cream for a complementary daily skincare routine.':'Pair Radiance Cream with Target Serum as part of a considered daily skincare routine.'}</p><Link className="editorial-link" to="/the-ritual">Discover the order of care <span aria-hidden="true">↗</span></Link></div><Link className="pdp-pairing-product" to={`/product/${other.slug}`}><img src={other.image} alt={other.name} width="400" height="400" loading="lazy" /><div><small>LUMICLEAR / {id==='serum'?'Nourish':'Treat'}</small><h3>{other.name}</h3><p>{formatPrice(other.price, other.currency)}</p><span>Discover the {id==='serum'?'cream':'serum'} ↗</span></div></Link></section>
  </div>
}
export default function ProductPage() { const {slug}=useParams();const {catalogue}=useCart();const live=catalogue.find(item=>item.slug===slug);const product=products.find(item=>item.slug===slug);return product?<ProductExperience key={product.id} id={product.id as ProductId} />:live?<section className="editorial-shell pt-[160px] pb-20"><div className="grid gap-10 md:grid-cols-2"><img src={live.image||'/assets/serum-main.jpeg'} alt={live.name} className="w-full rounded-[22px]"/><div><h1 className="section-title">{live.name}</h1><p className="mt-5">{live.shortDescription}</p><p className="mt-6">{formatPrice(live.price, live.currency)}</p><AddToBagButton productId={live.id} className="editorial-button mt-8"/></div></div></section>:<div className="customer-page"><section className="customer-unavailable customer-shell"><p className="customer-kicker">LUMICLEAR</p><h1>Product unavailable.</h1><p>This product address is unavailable. Explore the two current LUMICLEAR formulations.</p><Link className="customer-button" to="/shop">Explore the collection <span aria-hidden="true">↗</span></Link></section></div> }

