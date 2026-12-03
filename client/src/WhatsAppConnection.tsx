import {useEffect,useRef,useState} from 'react';
async function api(path:string,body?:any){const r=await fetch('/api/whatsapp/'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});const d=await r.json();if(!r.ok)throw Error(d.error||'Unable to load connection.');return d;}
let sdk:Promise<void>|null=null;
function loadSDK(platform:any){if(!sdk)sdk=new Promise((resolve,reject)=>{const ready=()=>{(window as any).FB.init({appId:platform.appId,version:platform.version,xfbml:false,cookie:false,autoLogAppEvents:false});resolve()};if((window as any).FB)return ready();const script=document.createElement('script');script.src='https://connect.facebook.net/en_US/sdk.js';script.async=true;script.crossOrigin='anonymous';script.onload=ready;script.onerror=()=>{sdk=null;reject(Error('Unable to load Meta sign-in. Check your connection or browser blocker.'))};document.head.appendChild(script)});return sdk;}
export default function WhatsAppConnection(){
 const [webhookCheck,setWebhookCheck]=useState<any>(null);
 const [data,setData]=useState<any>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[ready,setReady]=useState(false),[pin,setPin]=useState('');
 const attempt=useRef<any>(null),active=useRef(true),pinRef=useRef(pin);pinRef.current=pin;
 async function refresh(){const d=await api('connection');if(active.current)setData(d);return d;}
 async function prepare(d:any){if(!d.platform.ready)return;await loadSDK(d.platform);const {nonce}=await api('signup/start',{});attempt.current={nonce};if(active.current)setReady(true);}
 useEffect(()=>{active.current=true;refresh().then(prepare).catch(e=>setError(e.message));return()=>{active.current=false;attempt.current=null}},[]);
 async function finish(){const a=attempt.current;if(!a?.code||!a?.assets||a.sending)return;a.sending=true;setReady(false);
  try{const result=await api('signup/finish',{nonce:a.nonce,code:a.code,wabaId:a.assets.waba_id,phoneNumberId:a.assets.phone_number_id,pin:pinRef.current});if(active.current){setData((d:any)=>({...d,connection:result.connection}));setPin('');setError('')}}catch(e:any){if(active.current)setError(e.message)}finally{setBusy(false);attempt.current=null;}
 }
 useEffect(()=>{const onMessage=(event:MessageEvent)=>{
  let url:URL;try{url=new URL(event.origin)}catch{return;}if(url.protocol!=='https:'||!(url.hostname==='facebook.com'||url.hostname.endsWith('.facebook.com')))return;
  const a=attempt.current;if(!a?.launched)return;
  try{const d=typeof event.data==='string'?JSON.parse(event.data):event.data;if(d.type!=='WA_EMBEDDED_SIGNUP')return;if(d.event==='FINISH'){a.assets=d.data;finish()}else if(['CANCEL','ERROR'].includes(d.event)){setBusy(false);setError('WhatsApp setup was cancelled or could not finish. Refresh the connection panel to start again.');attempt.current=null;setReady(false)}}catch{}
 };window.addEventListener('message',onMessage);return()=>window.removeEventListener('message',onMessage)},[]);
 function connect(){const a=attempt.current;if(!a||!ready||!data)return;setError('');setBusy(true);a.launched=true;
  (window as any).FB.login((response:any)=>{if(response.authResponse?.code){a.code=response.authResponse.code;finish();setTimeout(()=>{if(attempt.current===a&&!a.sending){setError('Meta did not return a complete account selection. Refresh and try again.');setBusy(false);setReady(false);attempt.current=null}},10000)}else{setBusy(false);setReady(false);setError('No Meta authorization was returned. Refresh to try again.');attempt.current=null;}},{config_id:data.platform.configId,response_type:'code',override_default_response_type:true,extras:{setup:{}}});
 }
 async function disconnect(){if(!window.confirm('Disconnect WhatsApp for this agency? Existing conversations will be kept.'))return;setBusy(true);try{await api('connection/disconnect',{confirm:true});await refresh();setReady(false);attempt.current=null;}catch(e:any){setError(e.message)}finally{setBusy(false)}}
 async function approvals(){setBusy(true);try{const d=await api('connection/refresh',{});setData(d);setError('')}catch(e:any){setError(e.message)}finally{setBusy(false)}}
 async function checkWebhook(){setBusy(true);setWebhookCheck(null);setError('');try{setWebhookCheck(await api('connection/check-webhook',{}))}catch(e:any){setError(e.message)}finally{setBusy(false)}}
 const c=data?.connection;
 return <section className="dash-panel wa-connection"><h3>Connect your business WhatsApp</h3><p>Your agency owns its number. UnityHome handles messages and replies inside this workspace.</p>
 {!data&&<p>Loading connection…</p>}
 {c?.status==='connected'?<><span className="status">Connected</span><h4>{c.businessName||'Business WhatsApp'} · {c.displayPhone}</h4><p>{c.lastWebhookAt?'Last incoming update: '+new Date(c.lastWebhookAt).toLocaleString('en-IN'):'Waiting for the first verified incoming update.'}</p>{c.tokenExpiresAt&&<p>Authorization expires: {new Date(c.tokenExpiresAt).toLocaleDateString('en-IN')}</p>}<p>{(c.templates||[]).length} of 3 automation templates approved in {c.language||'your language'}. Missing templates must be approved before their messages can send.</p></>:<p className="status">{c?.status==='reconnect_required'?'Reconnect required':'Not connected'}</p>}
 {data&&!data.platform.ready&&<p className="integration-banner">Client signup is disabled or its platform configuration is incomplete. Your administrator must enable signup after checking the Meta app settings and webhook. This panel does not verify Meta App Review approval.</p>}
 {data?.platform.ready&&!data.platform.messagingEnabled&&<p className="integration-banner">WhatsApp connection testing is enabled. Sending through connected client accounts is paused; existing automation continues through its current sender. Meta app permissions still determine who can complete signup.</p>}
 {data?.platform.ready&&<><label className="wa-pin">New Cloud API number only: six-digit registration PIN<input type="password" inputMode="numeric" autoComplete="new-password" maxLength={6} value={pin} onChange={e=>setPin(e.target.value.replace(/\D/g,''))}/></label><p className="tiny">Leave this empty for an already connected Cloud API number. Connecting a WhatsApp Business mobile-app number needs a separate supported onboarding flow.</p><button className="btn" disabled={!ready||busy} onClick={connect}>{busy?'Connecting…':c?.status==='connected'?'Reconnect WhatsApp':'Connect WhatsApp with Meta'}</button></>}
 <button className="btn outline small" disabled={busy} onClick={()=>{setError('');setReady(false);refresh().then(prepare).catch(e=>setError(e.message))}}>Refresh connection</button>
 {c?.status==='connected'&&<button className="btn outline small" disabled={busy} onClick={approvals}>Check template approvals</button>}
 {c?.status==='connected'&&<button className="btn outline small" disabled={busy} onClick={checkWebhook}>Check webhook subscription</button>}
 {webhookCheck&&c?.status==='connected'&&<p role="status">{webhookCheck.subscribed===true?'Meta confirms this app is subscribed to this WhatsApp account.':webhookCheck.subscribed===false?'This app is not subscribed to this WhatsApp account. Ask your administrator to restore the subscription.':'Meta returned an incomplete subscription list; subscription could not be confirmed.'}{webhookCheck.callbackOverride?' A custom callback override is configured; your administrator must check its destination.':''} {webhookCheck.lastWebhookAt?'Last incoming update: '+new Date(webhookCheck.lastWebhookAt).toLocaleString('en-IN'):'No verified incoming update has been recorded for this connection.'} This check does not send a message or verify message delivery.</p>}
 {['connected','reconnect_required'].includes(c?.status)&&<button className="text-button" disabled={busy} onClick={disconnect}>Disconnect this number</button>}
 {error&&<p role="alert" className="error">{error}</p>}{c?.error&&<p className="error">{c.error}</p>}
 </section>;
}
