import { Buffer } from 'node:buffer';
import { constants, closeSync, fstatSync, lstatSync, openSync, readSync, realpathSync, writeFileSync } from 'node:fs';
import { createHash, timingSafeEqual } from 'node:crypto';
import { isAbsolute, join } from 'node:path';

export const EF399_WEB_EVIDENCE_INPUTS = Object.freeze([
  '刚翻到张旧车票的照片，日期被裁掉了。原图好像在旧手机里。只要带日期那张，找不到就算了，别拿这张凑。',
  '那先不发了。对了，照片我今晚得备份，你给我写一句就行。',
  '行，这句就够了，不用再说了。',
]);
type Env = NodeJS.ProcessEnv;
type Send = { owner: string; turn: string; message: string; assistantHistory: string[] };
type Final = { owner: string; turn: string; complete: boolean; content: string };
const plainAnswer = /^[\p{Script=Han}\p{P}\p{N}\p{Zs}\r\n]+$/u;
const adaptiveInputMaximumBytes = 2048;
function matchesOperatorDigest(directory:string, sequence:number, input:string, uid:number):boolean {
  if(!Number.isInteger(sequence)||sequence<1||sequence>3||
    !input.trim()||Buffer.byteLength(input,'utf8')>adaptiveInputMaximumBytes)return false;
  let fd:number|undefined;
  try {
    const dir=lstatSync(directory);
    if(!dir.isDirectory()||dir.uid!==uid||(dir.mode&0o077)!==0||realpathSync(directory)!==directory)return false;
    const name=join(directory,`input-${sequence}.sha256`);
    fd=openSync(name,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    const entry=fstatSync(fd);
    if(!entry.isFile()||entry.uid!==uid||(entry.mode&0o077)!==0||entry.nlink!==1||entry.size!==65)return false;
    const bytes=Buffer.alloc(66);
    if(readSync(fd,bytes,0,bytes.length,0)!==65)return false;
    const record=bytes.subarray(0,65).toString('ascii');
    if(!/^[a-f0-9]{64}\n$/u.test(record))return false;
    return timingSafeEqual(Buffer.from(record.slice(0,64),'hex'),createHash('sha256').update(input,'utf8').digest());
  }catch{return false;}finally{if(fd!==undefined){try{closeSync(fd);}catch{}}}
}

export function makeEf399ScopedWebEvidence(env:Env, isPaired:(owner:string)=>boolean, now=Date.now, uid=process.getuid?.()) {
  const directory=env.EF399_QA_WEB_EVIDENCE_DIR;
  const adaptive=env.EF399_QA_WEB_EVIDENCE_ADAPTIVE==='1';
  const until=Number(env.EF399_DEV_FREEFORM_UNTIL_MS);
  let owner:string|undefined;
  const turns=new Map<string,number>();
  const finalized=new Set<string>();
  const allowed=(candidate:string)=>Boolean(env.NODE_ENV==='development'&&env.EF399_QA_WEB_EVIDENCE==='1'&&directory&&isAbsolute(directory)&&uid!==undefined&&
    Number.isSafeInteger(until)&&until>now()&&until-now()<=600_000&&
    (!owner||owner===candidate)&&isPaired(candidate));
  function save(name:string, value:unknown):boolean {
    if (!directory) return false;
    let fd:number|undefined;
    try {
      const st=lstatSync(directory);
      if (!st.isDirectory()||st.uid!==uid||(st.mode&0o077)!==0||realpathSync(directory)!==directory) return false;
      fd=openSync(join(directory,name),constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
      writeFileSync(fd,JSON.stringify(value)+'\n','utf8');
      return true;
    } catch { return false; } finally { if(fd!==undefined){try { closeSync(fd); } catch { /* browser reply is independent of evidence output */ }} }
  }
  const strictAdaptive=env.NODE_ENV==='development'&&env.EF399_QA_WEB_EVIDENCE==='1'&&adaptive;
  const canSend=(e:Send)=>allowed(e.owner)&&turns.size<3&&!turns.has(e.turn)&&/^[-\w]{1,100}$/u.test(e.turn)&&
    finalized.size===turns.size&&Boolean(directory&&uid!==undefined&&matchesOperatorDigest(directory,turns.size+1,e.message,uid))&&
    e.assistantHistory.length===turns.size&&!e.assistantHistory.some(s=>s.length>4000);
  return {
    strictAdaptive, canSend,
    sent(e:Send):boolean {
      if(!allowed(e.owner)||turns.size>=3||turns.has(e.turn)||!/^[-\w]{1,100}$/u.test(e.turn)||
        finalized.size!==turns.size||(adaptive?(!directory||uid===undefined||!matchesOperatorDigest(directory,turns.size+1,e.message,uid)):e.message!==EF399_WEB_EVIDENCE_INPUTS[turns.size])||
        e.assistantHistory.length!==turns.size||e.assistantHistory.some(s=>s.length>4000))return false;
      const sequence=turns.size+1;
      if(save(sequence+'-sent.json',{sequence,turn:e.turn,assistantHistory:e.assistantHistory})){
        owner=e.owner; turns.set(e.turn,sequence);return true;
      }
      return false;
    },
    final(e:Final) {
      const sequence=turns.get(e.turn);
      if(!allowed(e.owner)||sequence===undefined||finalized.has(e.turn))return;
      const complete=e.complete&&Boolean(e.content.trim())&&e.content.length<=4000&&plainAnswer.test(e.content);
      if(save(sequence+'-final.json',complete?{sequence,turn:e.turn,complete,text:e.content}:{sequence,turn:e.turn,complete:false}))
        if (complete) finalized.add(e.turn);
    }
  };
}
