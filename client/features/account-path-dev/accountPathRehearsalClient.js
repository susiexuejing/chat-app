'use strict';
/* global exports */
// Proposed browser client. The existing DEV rehearsal does not import this module yet.
const ORIGIN='https://dev.douhaoyu.cn';
const BASE='/ceshi/api/auth/v1/chat-path';
const FIXTURES=Object.freeze({
  tired:'今天好累。',
  meeting:'开完会，最后那句话没人接。我还在想是不是我说错了。',
  follow:'还是刚才那场会，我后来直接问了大家怎么看。',
  friend:'朋友没回消息，我第一反应是自己是不是说错了。',
  mint:'明天我想买一盆薄荷。',
});
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const isUuid=v=>typeof v==='string'&&UUID.test(v);
const isPlain=v=>v&&typeof v==='object'&&!Array.isArray(v);
const closed=()=>({status:'not-available'});
const unavailable=()=>({status:'try-again'});
const tags={401:'login-required',403:'not-permitted',404:'not-available',409:'not-current'};
const limit=(v,max)=>typeof v==='string'&&Array.from(v).length<=max;
const recordsFrom=value=>{
  if (!Array.isArray(value)||value.length>25) return null;
  const out=[];
  for(const row of value) {
    const s=row?.summary;
    if (!isPlain(row)||!isUuid(row.id)||!isPlain(s)||!limit(s.event,160)||!limit(s.response,160)
      || (s.followThrough!==null&&!limit(s.followThrough,160))
      || !limit(row.note,500)||!limit(row.createdAt,40)||Number.isNaN(Date.parse(row.createdAt))
      || !Number.isSafeInteger(row.revision)||row.revision<1||typeof row.unlinked!=='boolean') return null;
    const {id,createdAt,note,unlinked,revision}=row;
    const {event,response,followThrough}=s;
    out.push({id,createdAt,note,unlinked,revision,summary:{event,response,followThrough}});
  }
  return out;
};
// Pending rows use the same editor but are not members of any pattern.
const pendingFrom=value=>{
  if(!Array.isArray(value)||value.length>25)return null;
  const out=[];
  for(const row of value) {
    if(!isPlain(row)||row.state!=='pending'||!isUuid(row.id)||
       (row.unlinked!==undefined&&typeof row.unlinked!=='boolean')||
       !isPlain(row.summary)||!limit(row.summary.event,120)||!limit(row.summary.response,68)||
       row.summary.followThrough!==null||(row.note!==null&&!limit(row.note,500))||
       !Number.isInteger(row.revision)||row.revision<1||row.revision>=2147483647)return null;
    out.push({id:row.id,state:'pending',note:row.note??'',revision:row.revision,unlinked:row.unlinked===true,
      summary:{event:row.summary.event,response:row.summary.response,followThrough:null}});
  }
  return out;
};
function createAccountPathRehearsalClient({enabled=false,environment,origin,request}={}) {
  const active=enabled===true&&environment==='DEV'&&origin===ORIGIN&&typeof request==='function';
  async function call(path,{body,signal}={}) {
    const options={method:body===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',redirect:'error',signal};
    if (body!==undefined) {
      options.headers={'Content-Type':'application/json'};
      options.body=JSON.stringify(body);
    }
    try {
      const res=await request(BASE+path,options);
      if (!res?.ok) return {failure:{status:tags[res?.status]??'try-again'}};
      return {data:await res.json()};
    } catch {return {failure:unavailable()};}
  }
  async function mutate(path, id, revision, note, signal) {
    if (!active) return closed();
    if (!isUuid(id)||!Number.isInteger(revision)||revision<1||revision>=2147483647
      || (path==='/note'&&(!limit(note,500)||note.includes('\u0000')))) return {status:'invalid-request'};
    const body=path==='/note'?{id,revision,note}:{id,revision};
    const {data,failure}=await call(path,{body,signal});
    if (failure) return failure;
    const expected=path==='/note'?'updated':'unlinked';
    if (data?.status!==expected||data.revision!==revision+1) return unavailable();
    return {status:expected,revision:data.revision};
  }
  return Object.freeze({
    editNote({id,revision,note}={},signal) {return mutate('/note',id,revision,note,signal);},
    unlink({id,revision}={},signal) {return mutate('/unlink',id,revision,undefined,signal);},
    async list(signal) {
      if (!active) return closed();
      const {data,failure}=await call('',{signal});
      if (failure) return failure;
      const records=data?.status==='signed-in'?recordsFrom(data.records):null;
      const pendingRecords=records&&data.pendingRecords!==undefined?pendingFrom(data.pendingRecords):undefined;
      return records?{status:'signed-in',records,...(pendingRecords?{pendingRecords}:{}),
        ...(data.pendingPartial===true&&pendingRecords?{pendingPartial:true}:{}),...(data.partial===true?{partial:true}:{})}:unavailable();
    },
    async sendFixture(key,requestId,signal) {
      if (!active) return closed();
      if (typeof key!=='string'||!Object.hasOwn(FIXTURES,key)||!isUuid(requestId)) return {status:'invalid-request'};
      const {data,failure}=await call('/rehearse',{signal,body:{requestId,text:FIXTURES[key],consent:true}});
      if (failure) return failure;
      if (data?.status!=='complete'||data.requestId!==requestId||!limit(data.reply,1800)) return unavailable();
      const hint=data.hint?.anchor===requestId?{anchor:requestId}:null;
      return {status:'complete',reply:data.reply,requestId,hint,...(data.pathStatus==='not-saved'?{pathStatus:'not-saved'}:{})};
    },
  });
}

/** The DEV view does not network directly. This adapter cannot choose a foreign origin. */
function createBrowserAccountPathRehearsal({enabled=false,environment,browser}={}) {
  return createAccountPathRehearsalClient({enabled,environment,origin:browser?.location?.origin,
    request:typeof browser?.fetch==='function' ? (path,options)=>browser.fetch(path,options) : undefined,
  });
}

exports.createAccountPathRehearsalClient=createAccountPathRehearsalClient;
exports.createBrowserAccountPathRehearsal=createBrowserAccountPathRehearsal;

