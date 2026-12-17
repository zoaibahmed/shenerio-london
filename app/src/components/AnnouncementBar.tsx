import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { privateReview } from '@/data/homepage'
import { activeAnnouncements } from '@/data/announcements'
import { api } from '@/lib/api'
const defaults=activeAnnouncements(privateReview).map(({category,text,to},index)=>({id:String(index),category,text,to}))
export default function AnnouncementBar(){
  const [index,setIndex]=useState(0),[paused,setPaused]=useState(false),[interacting,setInteracting]=useState(false)
  const [messages,setMessages]=useState(defaults)
  useEffect(()=>{
    const controller=new AbortController()
    const refresh=()=>void api<{managed:boolean;items:{_id:string;name:string;text:string;url?:string}[]}>('/content/announcements','GET',undefined,{},controller.signal)
      .then(({managed,items})=>{if(!controller.signal.aborted)setMessages(managed?items.map(row=>({id:row._id,category:row.name,text:row.text,to:row.url&&/^(https:\/\/|\/(?![/\\]))/.test(row.url)?row.url : ''})):defaults)})
      .catch(()=>{})
    refresh()
    const timer=window.setInterval(()=>{if(!document.hidden)refresh()},60_000)
    return()=>{controller.abort();clearInterval(timer)}
  },[])
  const [reduced,setReduced]=useState(()=>matchMedia('(prefers-reduced-motion: reduce)').matches), options=useRef<HTMLDetailsElement>(null)
  useEffect(()=>{const media=matchMedia('(prefers-reduced-motion: reduce)'),update=()=>setReduced(media.matches);media.addEventListener('change',update);return()=>media.removeEventListener('change',update)},[])
  useEffect(()=>{if(paused||interacting||reduced||messages.length<2)return;const timer=window.setInterval(()=>{if(!document.hidden)setIndex(value=>(value+1)%messages.length)},6000);return()=>clearInterval(timer)},[paused,interacting,reduced,messages.length])
  useEffect(()=>{const close=(event:PointerEvent)=>{if(!options.current?.contains(event.target as Node)&&options.current)options.current.open=false};const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'&&options.current?.open){options.current.open=false;options.current.querySelector('summary')?.focus()}};document.addEventListener('pointerdown',close);document.addEventListener('keydown',escape);return()=>{document.removeEventListener('pointerdown',close);document.removeEventListener('keydown',escape)}},[])
  const current=messages[index%messages.length]
  if(!current)return null
  const close=()=>{if(options.current)options.current.open=false}
  return <div className="store-announcement" onMouseEnter={()=>setInteracting(true)} onMouseLeave={()=>setInteracting(false)} onFocusCapture={()=>setInteracting(true)} onBlurCapture={event=>{if(!event.currentTarget.contains(event.relatedTarget))setInteracting(false)}}>
    {current.to.startsWith('https://')?<a key={current.id} href={current.to} onClick={close}>{current.text}</a>:
      current.to?<Link key={current.id} to={current.to} onClick={close}>{current.text}</Link>:<span key={current.id}>{current.text}</span>}
    {messages.length>1&&<details ref={options}><summary aria-label="Announcement options">···</summary><div>
      {messages.map((message,i)=><button type="button" key={message.id} aria-pressed={message.id===current.id} onClick={()=>setIndex(i)}>{message.category}</button>)}
      <button type="button" onClick={()=>setPaused(value=>!value)}>{paused?'Resume announcements':'Pause announcements'}</button>{privateReview&&<small>Commercial announcements await approval.</small>}
    </div></details>}
  </div>
}
