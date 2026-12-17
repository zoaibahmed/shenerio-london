import {useId,useState,type InputHTMLAttributes} from 'react';
import {Eye,EyeOff} from 'lucide-react';
export default function PasswordField({label='Password',visibilityLabel='password',error,help,...props}:InputHTMLAttributes<HTMLInputElement>&{label?:string;visibilityLabel?:string;error?:string;help?:string}){
  const id=useId(),[visible,setVisible]=useState(false),Icon=visible?EyeOff:Eye;
  return <div className="account-password-field"><label htmlFor={id}>{label}</label><div className="account-password-control"><input {...props} id={id} type={visible?'text':'password'} aria-invalid={!!error} aria-describedby={error?id+'-error':help?id+'-help':undefined}/><button type="button" aria-label={(visible?'Hide ':'Show ')+visibilityLabel} aria-controls={id} aria-pressed={visible} onClick={()=>setVisible(v=>!v)}><Icon size={18} strokeWidth={1.4}/></button></div>{error?<span className="account-field-error" id={id+'-error'}>{error}</span>:help?<p className="account-help" id={id+'-help'}>{help}</p>:null}</div>;
}
