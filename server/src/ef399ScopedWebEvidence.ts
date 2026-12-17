import { constants, closeSync, lstatSync, openSync, realpathSync, writeFileSync } from 'node:fs';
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
export function makeEf399ScopedWebEvidence(env:Env, isPaired:(owner:string)=>boolean, now=Date.now, uid=process.getuid?.()) {
  const directory=env.EF399_QA_WEB_EVIDENCE_DIR;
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
  return {
    sent(e:Send) {
      if(!allowed(e.owner)||turns.size>=3||turns.has(e.turn)||!/^[-\w]{1,100}$/u.test(e.turn)||
        finalized.size!==turns.size||e.message!==EF399_WEB_EVIDENCE_INPUTS[turns.size]||
        e.assistantHistory.length!==turns.size||e.assistantHistory.some(s=>s.length>4000))return;
      const sequence=turns.size+1;
      if(save(sequence+'-sent.json',{sequence,turn:e.turn,assistantHistory:e.assistantHistory})){
        owner=e.owner; turns.set(e.turn,sequence);
      }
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
