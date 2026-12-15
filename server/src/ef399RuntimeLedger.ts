import { Buffer } from 'node:buffer';
import { constants as C, closeSync, fstatSync, fsyncSync, lstatSync, openSync, readFileSync, unlinkSync, writeSync } from 'node:fs';
import { dirname, isAbsolute } from 'node:path';
type Reservation = {day:string;requestId:string;worstMicroYuan:number};
const maximum=10_000_000;
const isAmount=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0&&x<=maximum;
const requestIdShape=/^[\w-]{1,100}$/u;
// Contract: exactly one previously provisioned per-day book on the approved DEV
// host. Native exclusive lock makes reading+appending an atomic reservation.
// Lack of a book, stale lock, or partial final record is never a zero balance.
export function reserveOnExistingBook(book:string, input:Reservation, uid:number):boolean {
 if(!isAbsolute(book)||!requestIdShape.test(input.requestId)||!isAmount(input.worstMicroYuan)||input.worstMicroYuan===0) return false;
 let fd:number|undefined, lock:number|undefined;
 const lockName=book+'.lock';
 try{
   const dir=lstatSync(dirname(book));
   if(!dir.isDirectory()||dir.uid!==uid||(dir.mode&0o077)!==0)return false;
   lock=openSync(lockName,C.O_CREAT|C.O_EXCL|C.O_WRONLY|C.O_NOFOLLOW,0o600);
   fd=openSync(book,C.O_RDWR|C.O_APPEND|C.O_NOFOLLOW|C.O_NONBLOCK);
   const meta=fstatSync(fd);
   if(!meta.isFile()||meta.uid!==uid||meta.nlink!==1||(meta.mode&0o077)!==0||meta.size>64*1024)return false;
   const raw=readFileSync(fd,'utf8');
   if(!raw.endsWith('\n'))return false;
   const [line,...entries]=raw.slice(0,-1).split('\n');
   const cfg=JSON.parse(line);
   if(cfg?.day!==input.day||!isAmount(cfg.baseline)||!isAmount(cfg.cap)||cfg.cap<1||cfg.baseline>cfg.cap)return false;
   const ids=new Set<string>();
   let total=cfg.baseline;
   for(const row of entries){
     const r=JSON.parse(row);
     if(!requestIdShape.test(r?.id??'')||ids.has(r.id)||!isAmount(r.worst)||r.worst===0)return false;
     ids.add(r.id);total+=r.worst;
     if(total>cfg.cap)return false;
   }
   if(ids.has(input.requestId)||total+input.worstMicroYuan>cfg.cap)return false;
   const entry=Buffer.from(JSON.stringify({id:input.requestId,worst:input.worstMicroYuan})+'\n');
   if(writeSync(fd,entry)!==entry.length)return false;
   fsyncSync(fd);
   return true;
 }catch{return false;}finally{
   if(fd!==undefined)closeSync(fd);
   if(lock!==undefined){closeSync(lock);try{unlinkSync(lockName);}catch{/* a remaining lock fails closed */}}
 }
}
