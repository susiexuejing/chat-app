// DEV candidate; safe to import without booting a live account route.
// Systemd, not this application, owns the named credential mount and arm file.
import {open,realpath,lstat} from 'node:fs/promises';
import {constants} from 'node:fs';
import {join,dirname} from 'node:path';
import {createConfiguredStandingFixtureSender} from './configuredStandingFixtureSender.candidate.mjs';
const credentialDir='/run/credentials/ef396-standing-account.service';
const armFile='/run/ef399-standing-operator/armed-window';
const receiptDir='/var/lib/ef399-standing-receipts';

async function readNamedCredential(directory,alias) {
  if(directory!==credentialDir||alias!=='ef399-bailian-dev')return undefined;
  let fd;
  try{
    if(await realpath(directory)!==directory)return undefined;
    fd=await open(join(directory,alias),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    const a=await fd.stat();
    if(!a.isFile()||a.nlink!==1||(a.uid!==0&&a.uid!==process.getuid())||(a.mode&0o077)!==0||
      a.size<1||a.size>512)return undefined;
    const buf=Buffer.alloc(513);
    try{
      const {bytesRead}=await fd.read(buf,0,buf.length,0);
      if(bytesRead!==a.size)return undefined;
      return buf.toString('ascii',0,bytesRead).replace(/\r?\n$/,'');
    }finally{buf.fill(0);}
  }catch{return undefined;}
  finally{if(fd)await fd.close().catch(()=>{});}
}

export async function createStandingFixtureSenderForRuntime({standing=false,env,db}={}) {
  if(standing!==true||env?.EF399_DEV_ACCOUNT_PATH!=='1'||env?.EF399_DEV_ACCOUNT_PATH_SEND!=='1'||
    env?.CREDENTIALS_DIRECTORY!==credentialDir)return undefined;
  // Missing runtime directories remain absent; no boot side effect or retry.
  try {
    const d=await lstat(receiptDir), a=await lstat(dirname(armFile));
    if(!d.isDirectory()||d.uid!==process.getuid()||(d.mode&0o777)!==0o700||
       !a.isDirectory()||a.uid!==0||(a.mode&0o022)!==0)return undefined;
  }catch{return undefined;}
  return createConfiguredStandingFixtureSender({enabled:true,environment:'DEV',db,armFile,claimDir:receiptDir,
    loadModelCredential:alias=>readNamedCredential(env.CREDENTIALS_DIRECTORY,alias),
    onUsage:({inputTokens,outputTokens})=>{
      process.stdout.write('EF399_DEV_FIXTURE_USAGE '+inputTokens+' '+outputTokens+'\n');
    }});
}
