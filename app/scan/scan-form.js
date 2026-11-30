'use client';
import {useEffect,useRef,useState} from 'react';
import Documents,{openDocument} from './documents';

async function call(action,body){
 const response=await fetch('/api/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store'});
 const result=await response.json();
 if(!response.ok)throw new Error(result.error||'Pokušajte ponovo.');
 return result;
}
function DocLink({id,children}){return <a href={'#'+id} onClick={event=>openDocument(event,id)}>{children}</a>;}
export default function ScanForm({docs,wording,version,approved}){
 const receipt=useRef(''),started=useRef(false);
 const [state,setState]=useState('loading'),[run,setRun]=useState(null),[error,setError]=useState('');
 useEffect(()=>{
  if(started.current)return;
  started.current=true;
  receipt.current=window.__slalomReceipt||'';delete window.__slalomReceipt;
  if(!receipt.current){setError('Skenirajte QR kod rezultata ponovo.');setState('error');return;}
  call('preview',{receipt:receipt.current}).then(r=>{setRun(r);setState(r.saved?'saved':'ready');}).catch(e=>{setError(e.message);setState('error');});
 },[]);
 async function save(e){
  e.preventDefault();
  if(!approved||state!=='ready')return;
  const form=new FormData(e.currentTarget);
  setError('');setState('sending');
  try{
   await call('submit',{receipt:receipt.current,email:form.get('email'),phone:form.get('phone'),dateOfBirth:form.get('dateOfBirth'),legal:{rules:form.get('velo_rules_accept')==='yes',data:form.get('velo_personal_data_consent')==='yes',version}});
   setState('saved');
  }catch(e){setError(e.message);setState('ready');}
 }
 return <div lang="bs">
  <h1>Prijava rezultata</h1>
  {state==='loading'&&<p role="status">Provjeravamo potpisani rezultat.</p>}
  {run&&<section className="result"><label>Ime<input readOnly value={run.name}/></label><label>Vrijeme (sekunde)<input readOnly value={run.time}/></label></section>}
  {state==='saved'&&<section role="status"><h2>Rezultat je zabilježen</h2><p>Ponovna prijava ne mijenja zabilježeni rezultat.</p></section>}
  <Documents docs={docs}/>
  {state!=='saved'&&(run||!approved)&&<form onSubmit={save}>
   <label>E-mail<input name="email" type="email" autoComplete="email" required maxLength={254} disabled={!approved}/></label>
   <label>Telefon<input name="phone" type="tel" autoComplete="tel" placeholder="+387…" required maxLength={30} disabled={!approved}/></label>
   <label>Datum rođenja<input name="dateOfBirth" type="date" autoComplete="bday" required disabled={!approved}/></label>
   <fieldset className="velo-consent"><legend>Potvrde prije slanja rezultata</legend>
    <label><input type="checkbox" name="velo_rules_accept" value="yes" required/><span>{wording.rules.before}<DocLink id="velo-pravila">{wording.rules.link}</DocLink>{wording.rules.after}</span></label>
    <label><input type="checkbox" name="velo_personal_data_consent" value="yes" required/><span>{wording.data.before}<DocLink id="velo-privatnost">{wording.data.privacy}</DocLink>{wording.data.between}<DocLink id="velo-zastita">{wording.data.protection}</DocLink>{wording.data.after}</span></label>
   </fieldset>
   <button disabled={!approved||state!=='ready'}>{state==='sending'?'Slanje…':'Pošalji rezultat'}</button>
  </form>}
  {error&&<p role="alert">{error}</p>}
 </div>;
}
