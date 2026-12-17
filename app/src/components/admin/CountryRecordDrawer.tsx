import { useState, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';

export default function CountryRecordDrawer({ title, description, busy, close, children,className='', guardChanges=false, focusAfterClose }: {
  title:string; description:string; busy?:boolean; close:()=>void; children:ReactNode;className?:string;guardChanges?:boolean;
  focusAfterClose?:()=>HTMLElement|null;
}) {
  const [trigger]=useState(()=>document.activeElement instanceof HTMLElement ? document.activeElement : null);
  const [dirty,setDirty]=useState(false),[discard,setDiscard]=useState(false);
  function requestClose(){
    if(busy)return;
    if(guardChanges&&dirty){setDiscard(true);return;}
    close();
  }
  return <Dialog.Root open onOpenChange={open=>{if(!open)requestClose();}}>
    <Dialog.Portal>
      <Dialog.Overlay className="adm-dialog-overlay"/>
      <Dialog.Content className={'adm-record-drawer adm-staff-drawer country-drawer '+className} onCloseAutoFocus={event=>{
        event.preventDefault();
        requestAnimationFrame(()=>{
          const target=focusAfterClose?.()??trigger;
          if(target?.isConnected&&!target.matches(':disabled'))target.focus({preventScroll:true});
          else document.querySelector<HTMLElement>('.admin-shell main h1')?.focus({preventScroll:true});
        });
      }}>
        <Dialog.Close className="adm-dialog-close" type="button" aria-label="Close" disabled={busy}><X size={19}/></Dialog.Close>
        <header><Dialog.Title>{title}</Dialog.Title><Dialog.Description>{description}</Dialog.Description></header>
        {discard&&<section className="staff-discard" role="alert" aria-label="Unsaved changes">
          <h3>Discard changes?</h3><p>Your edits have not been saved.</p>
          <div className="country-row-actions">
            <button className="adm-button" type="button" ref={button=>{button?.focus();}} onClick={()=>setDiscard(false)}>Keep editing</button>
            <button className="adm-button-danger" type="button" onClick={close}>Discard changes</button>
          </div>
        </section>}
        <div hidden={discard} onChangeCapture={()=>{if(guardChanges)setDirty(true);}}>{children}</div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
