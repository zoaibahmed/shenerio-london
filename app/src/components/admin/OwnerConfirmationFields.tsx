import { useId } from 'react';

export function OwnerPasswordField({ name = 'ownerPassword', label = 'Owner password', disabled = false, optional = false }: {
  name?:string; label?:string; disabled?:boolean; optional?:boolean;
}) {
  const id=useId();
  return <label htmlFor={id}>{label}
    <input id={id} name={name} type="password" autoComplete="off" spellCheck={false} maxLength={72} required={!optional} disabled={disabled}/>
  </label>;
}

export function ChangeReasonField({ label = 'Reason for change', name = 'reason', maxLength = 500 }: {
  label?:string; name?:string; maxLength?:number;
}) {
  const id=useId();
  return <label htmlFor={id}>{label}
    <textarea id={id} name={name} rows={2} autoComplete="off" maxLength={maxLength} required/>
  </label>;
}
