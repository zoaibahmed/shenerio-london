import {Feedback} from "@/components/Feedback";
import {readableError} from "@/lib/notifications";
import "./CustomerAccount.css";
import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
export default function AccountAction({action}:{action:"request-reset"|"reset"|"unsubscribe"}) {
  const [params,setParams]=useSearchParams(), auth=useAuth();
  const [message,setMessage]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false),[complete,setComplete]=useState(false);
  const requesting=action==="request-reset", resetting=action==="reset", token=params.get("token"), invitation = resetting && params.get("purpose")==="staff", minimum = invitation ? 16 : 12;
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();setError("");setMessage("");
    const form=new FormData(event.currentTarget);
    if(resetting && form.get("password")!==form.get("confirmation")){setError("Your passwords do not match. Please check both fields.");return;}
    setBusy(true);
    try {
      if(requesting){
        const result=await api<{message:string}>("/auth/password-reset/request","POST",{email:form.get("email")});
        setMessage(result.message);
      }else{
        await api(invitation?"/auth/staff-invitation/accept":resetting?"/auth/password-reset/confirm":"/newsletter/unsubscribe","POST",{token,...(resetting?{password:form.get("password")}: {})});
        if(resetting){auth.clearSession();setParams({}, {replace:true});}
        setMessage(invitation?"Your staff account is ready. Sign in with your new password and email verification code.":resetting?"Your password has been updated. Please sign in with your new password. Email verification is still required.":"Your subscription has been cancelled.");
      }
      setComplete(true);
    }catch(e){setError(readableError(e));}finally{setBusy(false);}
  }
  return <section className="account-experience account-recovery">
    <div className="account-recovery-panel">
      <p className="account-kicker">SHENERIO LONDON / YOUR ACCOUNT</p>
      <h1>{requesting?"A fresh start.":invitation?"Set up your staff account.":resetting?"Reset your password.":"Your subscription."}</h1>
      <p>{requesting?"Enter the email address associated with your account. We will send you a secure link to choose a new password.":invitation?"Choose a unique password for this staff account. Your next sign-in will also require an email code.":resetting?"Choose a new password of 12–72 characters. Your existing sessions will be signed out for your security.":"Manage your SHENERIO email updates."}</p>
      {message && <Feedback tone="success" title={requesting?"Check your inbox":resetting?"Your password is updated":"Subscription updated"}>{message}</Feedback>}
      {error && <Feedback tone="error" title="Please check your details">{error}</Feedback>}
      {complete?<>
        {requesting && <button className="account-text-button" onClick={()=>{setComplete(false);setMessage("");}}>Try another email</button>}
        <Link to="/account" className="account-primary">Return to sign in</Link>
      </>: !requesting && !token ? <p className="mt-6">Please use the personal link in your email. {resetting && !invitation && <Link className="account-text-button" to="/forgot-password">Request a new reset link</Link>}</p>:
      <form onSubmit={submit} className="account-form" aria-busy={busy}>
        {requesting?<label>Email address<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>:resetting?<>
          <label>New password<input name="password" type="password" autoComplete="new-password" required minLength={minimum} maxLength={72} aria-describedby="password-guidance" /></label>
          <p id="password-guidance" className="account-help">Use a unique password of at least {minimum} characters.</p>
          <label>Confirm new password<input name="confirmation" type="password" autoComplete="new-password" required minLength={minimum} maxLength={72} /></label>
        </>:<p>Confirm that you would like to stop receiving SHENERIO email updates.</p>}
        <button disabled={busy} className="account-primary">{busy?"Please wait…":requesting?"Send reset link":resetting?"Update password":"Unsubscribe"}</button>
        {resetting && !invitation && <Link to="/forgot-password" className="account-text-button">Request a new reset link</Link>}
        <Link to="/account" className="account-return">Back to sign in</Link>
      </form>}
    </div>
  </section>;
}
