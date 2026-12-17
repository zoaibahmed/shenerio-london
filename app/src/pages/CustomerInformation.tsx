import { Link } from 'react-router'
import { useEffect, useState } from 'react'
import { api } from '@/lib/api'
import { careInformation } from '@/data/customerCare'
import { openCustomerCare } from '@/lib/customerCare'
import { useEditorialMetadata } from '@/lib/useEditorialMetadata'
import './CustomerPages.css'

export function CustomerInformation({ topic }: { topic:string }) {
  const information=careInformation[topic]
  const [record,setRecord]=useState<{topic:string;body:string}>()
  const published=record?.topic===topic?record.body:undefined
  useEffect(()=>{
    if(!['terms','privacy','returns','shipping'].includes(topic))return
    const controller=new AbortController()
    void api<{policy:{body:string}|null}>('/store-policies/'+topic,'GET',undefined,{},controller.signal)
      .then(result=>setRecord(result.policy?{topic,body:result.policy.body}:undefined))
      .catch(()=>{/* Keep the existing customer-care state on service failure. */})
    return()=>controller.abort()
  },[topic])
  useEditorialMetadata(information.title,information.pending&&!published)
  if(published)return <div className="customer-page"><section className="customer-unavailable customer-shell"><p className="customer-kicker">Customer Care</p><h1>{information.title}</h1><div style={{whiteSpace:'pre-wrap'}}>{published}</div><Link className="customer-button" to="/contact">Contact information</Link></section></div>
  return <div className="customer-page"><section className="customer-unavailable customer-shell"><p className="customer-kicker">Customer Care / Awaiting approval</p><h1>{information.title}</h1>{information.copy.map(paragraph=><p key={paragraph} style={{marginBottom:18}}>{paragraph}</p>)}<Link className="customer-button" to="/contact">Contact information <span aria-hidden="true">↗</span></Link><button type="button" className="customer-text-link" style={{marginLeft:23}} onClick={openCustomerCare}>Customer Care <span aria-hidden="true">↗</span></button></section></div>
}
export function NotFound() { useEditorialMetadata('Page not found',true);return <div className="customer-page"><section className="customer-unavailable customer-shell"><p className="customer-kicker">SHENERIO / 404</p><h1>A different direction.</h1><p>This page could not be found. Return to the House or explore the LUMICLEAR collection.</p><Link className="customer-button" to="/">Return home <span aria-hidden="true">↗</span></Link><Link className="customer-text-link" style={{marginLeft:23}} to="/shop">Explore LUMICLEAR <span aria-hidden="true">↗</span></Link></section></div> }
