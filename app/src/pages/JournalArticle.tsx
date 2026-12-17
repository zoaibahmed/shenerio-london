import { useEffect, useRef } from 'react'
import { Link, useNavigationType, useParams } from 'react-router'
import { accessibleArticle, isPublishedArticle } from '@/data/journal'
import { privateReview } from '@/data/homepage'
import { useEditorialMetadata } from '@/lib/useEditorialMetadata'
import './EditorialPages.css'
import './EditorialType.css'
import './Journal.css'

export default function JournalArticle() {
  const { slug } = useParams(), article = accessibleArticle(slug, privateReview)
  const heading = useRef<HTMLHeadingElement>(null), navigation = useNavigationType()
  useEffect(() => { if (navigation === 'PUSH') heading.current?.focus({ preventScroll: true }) }, [slug, navigation])
  const published = article ? isPublishedArticle(article) : false
  useEditorialMetadata(article?.title ?? 'Article unavailable', !published)
  if (!article) return <div className="editorial-page journal-unavailable"><section className="editorial-shell"><p className="editorial-kicker">The SHENERIO Journal</p><h1 ref={heading} tabIndex={-1}>This story is not<br /> available yet.</h1><p>Only reviewed, published editorial content is available here. This article may still be in preparation, or the address may be incorrect.</p><Link className="editorial-button" to="/journal">Return to the Journal <span aria-hidden="true">↗</span></Link></section></div>
  const related = article.related.map(item => accessibleArticle(item, privateReview)).filter(item => item !== undefined)
  return <div className="editorial-page journal-article-page">
    <header className="journal-article-opening editorial-shell"><Link className="editorial-link journal-back" to="/journal"><span aria-hidden="true">←</span>The SHENERIO Journal</Link><p className="editorial-kicker">{article.category}{!published && ' / Private unpublished draft'}</p><h1 ref={heading} tabIndex={-1}>{article.title}</h1><p className="journal-article-deck">{article.excerpt}</p></header>
    <figure className={`journal-article-hero editorial-shell journal-article-hero-${article.slug}`}><div><img src={article.image} srcSet={`${article.imageSmall} 640w, ${article.image} 1400w`} sizes="(max-width:767px) 100vw, 90vw" alt={article.imageAlt} width="1400" height="2100" fetchPriority="high" /></div><figcaption>{article.imageNote}</figcaption></figure>
    <div className="journal-article-reading editorial-shell">{!published && <aside className="journal-draft-notice" aria-label="Draft status"><p className="editorial-kicker">Private source excerpt / Not a finished article</p><p>{article.draftNote}</p></aside>}
      <article className="journal-manuscript" aria-label={published ? article.title : 'Supplied draft excerpts'}>{article.sections.map(section => <section key={section.id} id={`article-${section.id}`}>{section.heading && <h2>{section.heading}</h2>}{section.paragraphs.map(paragraph => <p key={paragraph}>{paragraph}</p>)}</section>)}</article>
      {!published && <p className="journal-source-note">Source: {article.source}. Product ingredient associations remain subject to final manufacturer confirmation. No full article, author, publication date or clinical evidence has been invented.</p>}
      <div className="journal-article-context"><p className="editorial-kicker">Explore the collection</p><h2>From understanding<br /> to everyday care.</h2><p>Discover the two complementary LUMICLEAR formulations and how to use them within your routine.</p><nav aria-label="Related skincare pages"><Link className="editorial-link" to="/product/lumiclear-target-serum">Target Serum <span aria-hidden="true">↗</span></Link><Link className="editorial-link" to="/product/lumiclear-radiance-cream">Radiance Cream <span aria-hidden="true">↗</span></Link><Link className="editorial-link" to="/the-ritual">The daily ritual <span aria-hidden="true">↗</span></Link></nav></div>
    </div>
    <nav className="journal-related editorial-shell" aria-label="Related Journal reading"><div><p className="editorial-kicker">Continue exploring</p><h2>{published ? 'Related reading.' : 'Related private study.'}</h2></div>{related.map(item => <Link key={item.slug} to={`/journal/${item.slug}`}><small>{item.category} / {isPublishedArticle(item) ? 'Article' : 'Private draft'}</small><span>{item.title}</span><span aria-hidden="true">↗</span></Link>)}<Link className="journal-all-stories editorial-link" to="/journal">Back to the Journal <span aria-hidden="true">↗</span></Link></nav>
  </div>
}
