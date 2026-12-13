import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {readFile} from "node:fs/promises";
import {SOCKET,FD_NAME} from "./unix-ingress.candidate.mjs";
import {productionTarget} from "./bootstrap.candidate.mjs";
import {supervise} from './supervisor.candidate.mjs';

const env={EF_QUIZ_PROD_MODE:'approved-public-ceshi',EF_QUIZ_PROD_MANIFEST:'a'.repeat(64)};

test('disabled or invalid digest does not load the production binding',async()=>{
 for(const state of [{},{...env,EF_QUIZ_PROD_MANIFEST:'invalid'}])
  assert.equal(await supervise({env:state,loadBinding(){assert.fail();}}),false);
});

test('stop during credential startup revokes activation and closes exactly once',async()=>{
 const signals=new EventEmitter();
 let closed=0;
 const result=await supervise({env,signals,loadBinding:async()=>({security:{active:()=>true}}),
  start:async args=>{
   assert.equal(args.env,env);
   assert.equal(args.security.active(),true);
   signals.emit('SIGTERM');
   signals.emit('SIGINT');
   assert.equal(args.security.active(),false);
   return {close:async()=>{closed++;}};
  }});
 assert.equal(result,true);
 assert.equal(closed,1);
 assert.equal(signals.listenerCount('SIGTERM'),0);
 assert.equal(signals.listenerCount('SIGINT'),0);
});

test('missing binding cannot reach the runtime and removes handlers',async()=>{
 const signals=new EventEmitter();
 await assert.rejects(supervise({env,signals,loadBinding:async()=>{throw Error('missing');},start(){assert.fail();}}),/missing/);
 assert.equal(signals.listenerCount('SIGTERM'),0);
});

test('staged units match the Unix ingress and separate database identity and remain opt-in',async()=>{
 const lines=async name=>(await readFile(new URL('./systemd/ef-ceshi-production.'+name,import.meta.url),'utf8')).split('\n');
 const socket=await lines('socket'), service=await lines('service');
 assert.deepEqual(socket.filter(x=>x.startsWith('Listen')),['ListenStream='+SOCKET]);
 for(const expected of ['SocketUser=root','SocketGroup=ef-ceshi-prod-edge','SocketMode=0660',
  'DirectoryMode=0755','FileDescriptorName='+FD_NAME,'Accept=no','Service=ef-ceshi-production.service'])
  assert.ok(socket.includes(expected),expected);
 for(const expected of ['User='+productionTarget.user,'SupplementaryGroups=ef-ceshi-prod-edge',
  'BindsTo=ef-ceshi-production.socket','Restart=no','ProtectSystem=strict','NoNewPrivileges=yes'])
  assert.ok(service.includes(expected),expected);
 assert.ok(!socket.includes('[Install]')&&!service.includes('[Install]'));
 assert.ok(!service.some(x=>x.startsWith('Environment=')&&x.includes('approved-public-ceshi')));
});
