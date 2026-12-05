import {graph} from './provider.js';
export function templateDetails(t){
 const body=t.components?.find(c=>c.type==='BODY')?.text||'';
 const indices=[...new Set([...body.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map(m=>Number(m[1])))].sort((a,b)=>a-b);
 const unsupported=t.parameter_format==='NAMED'||/\{\{\s*[^\d\s}]/.test(body)||indices.some((n,i)=>n!==i+1)||indices.length>30||!body||t.components?.some(c=>!['BODY','FOOTER','HEADER'].includes(c.type)||c.type==='HEADER'&&(c.format!=='TEXT'||/\{\{/.test(c.text||'')));
 return {name:String(t.name||''),language:String(t.language||''),status:String(t.status||''),category:String(t.category||''),body,parameterCount:indices.length,sendable:t.status==='APPROVED'&&!unsupported,unsupported:!!unsupported};
}
export async function listTemplates(account,{name}={}){
 const items=[];let after;
 for(let page=0;page<5;page++){
  const result=await graph(account.connection.wabaId+'/message_templates',{token:account.token,query:{fields:'name,status,language,category,parameter_format,components',limit:'100',...(name?{name}:{}),...(after?{after}:{})}});
  if(!Array.isArray(result.data))throw Object.assign(Error('Meta returned an invalid template list.'),{status:502});
  items.push(...result.data.map(templateDetails));
  if(!result.paging?.next)return {templates:items,truncated:false};
  after=result.paging?.cursors?.after;
  if(typeof after!=='string'||after.length>4096)return {templates:items,truncated:true};
 }
 return {templates:items,truncated:true};
}
export async function approvedTemplate(account,input){
 if(!input||typeof input.name!=='string'||!/^[a-z0-9_]{1,512}$/.test(input.name)||typeof input.language!=='string'||!/^[a-z]{2,3}(?:_[A-Za-z]{2,4})?$/.test(input.language)||!Array.isArray(input.parameters))throw Object.assign(Error('Select a template and language.'),{status:400});
 const {templates}=await listTemplates(account,{name:input.name});
 const t=templates.find(t=>t.name===input.name&&t.language===input.language);
 if(!t?.sendable)throw Object.assign(Error('This template is not approved or needs unsupported media, named variables or buttons.'),{status:409});
 if(input.parameters.length!==t.parameterCount||input.parameters.some(v=>typeof v!=='string'||!v.trim()||v.length>1024||/[\r\n\t]/.test(v)))throw Object.assign(Error('Fill every template variable with a single line of text (up to 1024 characters).'),{status:400});
 const parameters=input.parameters.map(v=>v.trim());
 return {text:t.body.replace(/\{\{\s*(\d+)\s*\}\}/g,(_,n)=>parameters[Number(n)-1]),template:{name:t.name,language:{code:t.language},...(parameters.length?{components:[{type:'body',parameters:parameters.map(text=>({type:'text',text}))}]}:{})}};
}
