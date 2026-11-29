import {useEffect, useState} from 'react';

const labels:Record<string,string> = {draft:'Paused / needs setup',queued:'Scheduled',sending:'Sending',accepted:'Accepted by providers',unknown:'Review in n8n',failed:'Rejected',cancelled:'Cancelled',delivered:'Delivery confirmed'};
export default function AutomationPanel(){
 const [data,setData]=useState<any>(null);const [error,setError]=useState('');const [busy,setBusy]=useState('');
 async function refresh(){try{const r=await fetch('/api/automation');const d=await r.json();if(!r.ok)throw Error(d.error||'Unable to load automation activity.');setData(d);setError('')}catch(e:any){setError(e.message)}}
 useEffect(()=>{refresh()},[]);
 async function retry(event:any){setBusy(event.id);try{const r=await fetch('/api/automation/'+event.id+'/retry',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({confirm:true})});const d=await r.json();if(!r.ok)throw Error(d.error);await refresh()}catch(e:any){setError(e.message)}finally{setBusy('')}}
 return <section className="dash-panel"><h3>Message activity</h3><p>{!data?'Loading activity…':data.settings.state==='paused'?'Automation is paused. Requests are saved for your team.':data.settings.state==='setup_required'?'Complete the connection setup before sending messages.':data.settings.mode==='test'?'Test mode: only the configured test recipients can receive messages.':'Live mode: opted-in inquiries can receive updates.'}</p>
 {data?.settings.missing?.length>0&&<p className="muted">Setup needed: {data.settings.missing.join(' · ')}</p>}
 <button className="btn outline small" onClick={refresh}>Refresh activity</button>
 {error&&<p className="error" role="alert">{error}</p>}
 {data?.events.length===0&&<p>No message events yet. Only inquiries with communication consent create events.</p>}
 {data?.events.length>0&&<div className="table-scroll"><table><thead><tr><th>Inquiry</th><th>Update</th><th>Status</th><th>Timing</th></tr></thead><tbody>{data.events.map((event:any)=><tr key={event.id}><td>{event.reference||'Earlier inquiry'}</td><td>{event.eventType.replaceAll('_',' ')}<small>{Object.entries(event.channels).map(([name,value]:any)=>name.replaceAll('_',' ')+': '+(value.deliveryStatus||value.status)+(value.deliveryErrorCode?' ('+value.deliveryErrorCode+')':value.errorCode?' ('+value.errorCode+')':'')).join(' · ')}</small></td><td><span className="status">{labels[event.status]||event.status}</span>{event.error&&<small>{event.error}</small>}{Object.values(event.channels).map((value:any,index:number)=>(value.deliveryError||value.errorMessage)?<small key={index}>{value.deliveryError||value.errorMessage}</small>:null)}{['draft','failed'].includes(event.status)&&<button className="text-button" disabled={!!busy} onClick={()=>retry(event)}>{busy===event.id?'Checking…':'Review & send this event'}</button>}</td><td>{new Date(event.dueAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST</td></tr>)}</tbody></table></div>}
 <p className="tiny">Accepted means the provider accepted a request. It does not confirm delivery or reading. Uncertain results require review before another send.</p></section>
}
