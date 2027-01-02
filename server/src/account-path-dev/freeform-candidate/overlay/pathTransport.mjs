import {Buffer} from 'node:buffer';
import {restrictToSyntheticDevPath} from '../../syntheticTurn.candidate.mjs';

const HOST = 'dev.douhaoyu.cn';
const ORIGIN = 'https://' + HOST;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const BASE = '/ceshi/api/auth/v1/chat-path';
const historyOperations=Object.freeze({latest:[],list:['before'],read:['conversation','after'],rename:['conversation','title'],resume:['conversation','through']});
const result = (http, body) => ({http,headers:{'Cache-Control':'no-store','Content-Type':'application/json; charset=utf-8'},body});
const bad = () => result(400,{status:'invalid-request'});
const unauth = () => result(401,{status:'login-required'});
const hidden = () => result(404,{status:'not-found'});
const unavailable = () => result(503,{status:'try-again'});

// Leave headroom under the standing Unix listener's 8192-byte response cap.
// Return a whole newest-first prefix; never cut a note, JSON object, or stored row.
function pathReadBody(records) {
  if(!Array.isArray(records)||records.length>25)return null;
  const shown=[];
  for (const row of records) {
    if(Buffer.byteLength(JSON.stringify({status:'signed-in',records:[...shown,row],partial:true}))>7900)break;
    shown.push(row);
  }
  if(records.length&&!shown.length)return null;
  return {status:'signed-in',records:shown,...(shown.length<records.length?{partial:true}:{})};
}

export function createDevPathTransport({enabled=false, resolveExistingSession, authorizeFixtureAccount, store, syntheticTurn, enableAccountTurn=false, accountTurn, acknowledgeShown, capturePreference, accountConversation,enableCognitionRetry=false}={}) {
  if (enabled!==true) return async()=>hidden();
  if (typeof resolveExistingSession!=='function' || typeof authorizeFixtureAccount!=='function'
    || typeof store?.listPaths!=='function'
    || typeof store?.editNote!=='function' || typeof store?.unlinkObservation!=='function') throw new TypeError('missing path dependencies');
  if (enableAccountTurn===true && typeof accountTurn!=='function'&&typeof accountConversation!=='function') throw new TypeError('missing account turn');
  const sendSynthetic=restrictToSyntheticDevPath(syntheticTurn);
  // Only the private listener can pass verifiedIngress. Do not read a header for that flag.
  return async function dispatch({method,url,headers,rawBody,signal}={},verifiedIngress=false) {
    const editing=method==='POST'&&url===BASE+'/note';
    const unlinking=method==='POST'&&url===BASE+'/unlink';
    const reading=method==='GET'&&url===BASE;
    const sending=syntheticTurn?.enabled===true&&syntheticTurn.environment==='DEV'&&method==='POST'&&url===BASE+'/rehearse';
    const freeform=enableAccountTurn===true&&method==='POST'&&url===BASE+'/turn';
    const scoped=typeof accountConversation==='function';
    const acknowledging=enableAccountTurn===true&&(scoped||typeof acknowledgeShown==='function')&&method==='POST'&&url===BASE+'/turn/shown';
    const preference=enableAccountTurn===true&&typeof capturePreference?.read==='function'&&
      typeof capturePreference?.set==='function'&&url===BASE+'/preference'&&['GET','POST'].includes(method);
    if (verifiedIngress!==true || headers?.host!==HOST || !(reading||editing||unlinking||sending||freeform||acknowledging||preference)) return hidden();
    if ((headers.origin!==undefined&&headers.origin!==ORIGIN)
      || (headers['sec-fetch-site']!==undefined&&!['same-origin','none'].includes(headers['sec-fetch-site']))
      || (method==='POST'&&headers.origin!==ORIGIN)) return result(403,{status:'not-permitted'});
    if (headers.cookie===undefined) return unauth();
    if (typeof headers.cookie!=='string' || Buffer.byteLength(headers.cookie)>8192) return bad();
    let input;
    if (method==='POST') {
      if (typeof rawBody!=='string'||Buffer.byteLength(rawBody)>4096
        || typeof headers['content-type']!=='string'
        || !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(headers['content-type'])) return bad();
      try { input=JSON.parse(rawBody); } catch {return bad();}
      const start=scoped&&freeform&&input?.operation==='start';
      const history=scoped&&freeform&&Object.hasOwn(historyOperations,input?.operation)?['operation',...historyOperations[input.operation]]:null;
      const keys=history??(preference?['captureEnabled']:acknowledging?(scoped?['conversation','requestId']:['requestId']):start?['operation','previous']:freeform&&scoped?['conversation','requestId','text','consent',...(enableCognitionRetry===true&&Object.hasOwn(input??{},'retryOfRequestId')?['retryOfRequestId']:[])]:(sending||freeform)?['requestId','text','consent']:unlinking?['id','revision']:['id','revision','note']);
      if (!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==keys.length
        || !keys.every(k=>Object.hasOwn(input,k))||Object.hasOwn(input,'retryOfRequestId')&&(!UUID.test(input.retryOfRequestId??'')||input.requestId===input.retryOfRequestId)) return bad();
    } else if (rawBody!==undefined&&rawBody!=='') return bad();
    try {
      // This adapter is injected by the standing account listener: it rejects duplicate cookies
      // and derives digests using the existing private keys. Data methods check active DB owner again.
      const auth=await resolveExistingSession(headers.cookie);
      if (!auth) return unauth();
      // DEV rehearsal is fixture-only for reads and edits as well as creation.
      // The gate receives only server-resolved auth, not client claims.
      try {
        if (await authorizeFixtureAccount(auth)!==true) return hidden();
      } catch { return hidden(); }
      if (preference) {
        if (method==='POST'&&typeof input.captureEnabled!=='boolean')return bad();
        const item=method==='GET'?await capturePreference.read(auth,signal):
          await capturePreference.set(auth,input.captureEnabled,signal);
        if(item.status==='ready'&&typeof item.captureEnabled==='boolean')
          return result(200,{status:'ready',captureEnabled:item.captureEnabled});
        if(item.status==='login-required')return unauth();
        if(item.status==='not-current')return result(409,{status:'not-current'});
        return unavailable();
      }
      if (scoped&&(freeform||acknowledging)) {
        const {operation,...data}=input;
        const mode=acknowledging?'shown':operation==='start'||Object.hasOwn(historyOperations,operation)?operation:'send';
        const r=await accountConversation(auth,mode,data,signal);
        if(['ready','shown','complete','latest','history','transcript','renamed'].includes(r?.status))return result(200,r);
        if(r?.status==='login-required')return unauth();
        if(r?.status==='not-found')return hidden();
        if(r?.status==='invalid-request')return bad();
        if(r?.status==='consent-required')return result(403,{status:'consent-required'});
        if(['not-current','already-attempted','limited'].includes(r?.status))return result(409,{status:r.status});
        return unavailable();
      }
      if (acknowledging) {
        if(typeof input.requestId!=='string'||!UUID.test(input.requestId))return bad();
        return (await acknowledgeShown(auth,input.requestId,signal))===true
          ?result(200,{status:'shown'}):result(409,{status:'not-current'});
      }
      if (sending||freeform) {
        const r=freeform?await accountTurn(auth,input,signal):await sendSynthetic(auth,input);
        if (r.status==='complete') return result(200,r);
        if (r.status==='not-found') return hidden();
        if (r.status==='login-required') return unauth();
        if (r.status==='consent-required') return result(403,{status:'consent-required'});
        if (r.status==='invalid-request') return bad();
        if (r.status==='already-attempted'||r.status==='limited') return result(409,{status:r.status});
        return unavailable();
      }
      const r=reading?await store.listPaths(auth):
        unlinking?await store.unlinkObservation(auth,input):await store.editNote(auth,input);
      if(reading&&r.status==='signed-in') {
        const safeBody=pathReadBody(r.records);
        return safeBody?result(200,safeBody):unavailable();
      }
      if ((editing&&r.status==='updated')||(unlinking&&r.status==='unlinked')) return result(200,r);
      if (r.status==='login-required') return unauth();
      if (r.status==='invalid-request') return bad();
      if (r.status==='not-current') return result(409,{status:'not-current'});
      return unavailable();
    } catch {return unavailable();}
  };
}
