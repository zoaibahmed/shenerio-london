import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import * as Dialog from '@radix-ui/react-dialog'
import { Search, X } from 'lucide-react'
import { useCart } from '@/context/CartContext'
import { formatPrice } from '@/data/products'
import { journalArticles, isPublishedArticle } from '@/data/journal'
import './StoreDialogs.css'

const guides=[{to:'/shop',name:'The LUMICLEAR collection',words:'shop serum cream products'},{to:'/formulation',name:'Formulation',words:'ingredients niacinamide hydration squalane panthenol'},{to:'/the-ritual',name:'The Ritual',words:'routine morning evening use application'},{to:'/our-philosophy',name:'Our Philosophy',words:'house London Korea brand'},{to:'/faq',name:'Frequently asked questions',words:'help skin products orders shipping delivery returns'},{to:'/contact',name:'Contact',words:'customer care enquiry support'}]
export default function SearchOverlay({open,onClose}:{open:boolean;onClose:()=>void}) {
  const {catalogue:products}=useCart()
  const [query,setQuery]=useState(''),input=useRef<HTMLInputElement>(null),launcher=useRef<HTMLElement|null>(null)
  useEffect(()=>{const leave=()=>onClose();window.addEventListener('hashchange',leave);return()=>window.removeEventListener('hashchange',leave)},[onClose])
  const words=query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean),matches=(text:string)=>words.every(word=>text.toLocaleLowerCase().includes(word))
  const foundProducts=products.filter(item=>matches(`${item.name} ${item.id==='serum'?'treat lightweight hydration':'nourish moisturiser hydration'} lumiclear skincare ${item.price}`))
  const articles=journalArticles.filter(isPublishedArticle).filter(item=>matches(`${item.title} ${item.category} ${item.excerpt}`))
  const foundGuides=guides.filter(item=>matches(`${item.name} ${item.words}`)),count=foundProducts.length+articles.length+foundGuides.length
  return <Dialog.Root open={open} onOpenChange={value=>{if(!value)onClose()}}><Dialog.Portal><Dialog.Overlay className="store-flow-backdrop" /><Dialog.Content aria-modal="true" className="store-search-panel" aria-label="Search" onOpenAutoFocus={event=>{launcher.current=document.activeElement as HTMLElement;event.preventDefault();input.current?.focus()}} onCloseAutoFocus={event=>{event.preventDefault();if(launcher.current?.isConnected)launcher.current.focus({preventScroll:true})}}><div className="store-search-shell"><div className="store-search-heading"><Dialog.Title>Search SHENERIO.</Dialog.Title><Dialog.Close className="store-flow-close" aria-label="Close search"><X size={21} strokeWidth={1.2} /></Dialog.Close></div><Dialog.Description>Explore the two LUMICLEAR formulations and skincare guidance from the House.</Dialog.Description><label className="store-search-input"><Search size={19} strokeWidth={1.2} /><span className="sr-only">Search products and skincare guidance</span><input ref={input} type="search" value={query} maxLength={150} placeholder="Serum, cream, ingredients…" onChange={event=>setQuery(event.target.value)} /></label><p className="store-search-count" role="status">{query?`${count} ${count===1?'result':'results'} for “${query}”`:'Explore LUMICLEAR and the House.'}</p>
    {foundProducts.length>0&&<div className="store-search-products">{foundProducts.map(product=><Link key={product.id} to={`/product/${product.slug}`} onClick={onClose}><img src={product.image} alt={product.name} width="160" height="160" /><span><strong>{product.name}</strong><small>{formatPrice(product.price, product.currency)}</small></span><span aria-hidden="true">↗</span></Link>)}</div>}
    {articles.length>0&&<div className="store-search-guides"><h3>Published Journal articles</h3>{articles.map(article=><Link to={`/journal/${article.slug}`} key={article.slug} onClick={onClose}>{article.title}<span aria-hidden="true">↗</span></Link>)}</div>}
    {foundGuides.length>0&&<div className="store-search-guides"><h3>From the House</h3>{foundGuides.map(item=><Link to={item.to} key={item.to} onClick={onClose}>{item.name}<span aria-hidden="true">↗</span></Link>)}</div>}
    {!count&&<div className="store-search-empty"><h3>No results found.</h3><p>Try “serum”, “cream” or “routine”, or explore the complete collection.</p><button type="button" className="store-flow-link" onClick={()=>{setQuery('');input.current?.focus()}}>Clear search</button></div>}
  </div></Dialog.Content></Dialog.Portal></Dialog.Root>
}
