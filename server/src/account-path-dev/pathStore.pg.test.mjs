import test from 'node:test';
import assert from 'node:assert/strict';
import {createFixtureAdmission,createOptedInFixtureResolver} from './fixtureAdmission.candidate.mjs';
import {composeQuizAndPath} from './accountDispatch.candidate.mjs';
import {createDevAccountTurn} from './accountTurn.mjs';
import {createDevPathTransport} from './pathTransport.mjs';
import {createOperatorWindowReader,createPrivateWindowClaim,createStandingFixtureReservation} from './standingFixtureReservation.candidate.mjs';
import {readFile,lstat,realpath,mkdtemp,rm,writeFile,mkdir} from 'node:fs/promises';
import {createServer,request} from 'node:http';
import {once} from 'node:events';
import {createDevPathStore,FIRST_PATTERN} from './pathStore.mjs';

const privateSocket=process.env.EF399_PRIVATE_FIXTURE_SOCKET;
async function fixtureHost() {
  if (privateSocket===undefined) return '127.0.0.1'; // fixed CI postgres service only
  assert.match(privateSocket,/^\/tmp\/ef399-db\.[A-Za-z0-9]{8}\/sock$/);
  const root=privateSocket.slice(0,-5);
  const [dir,parent,socket]=await Promise.all([lstat(privateSocket),lstat(root),lstat(privateSocket+'/.s.PGSQL.55439')]);
  assert.equal(await realpath(privateSocket),privateSocket);
  for (const item of [dir,parent]) {
    assert.ok(item.isDirectory());
    assert.equal(item.uid,process.getuid());
    assert.equal(item.mode&0o777,0o700);
  }
  assert.ok(socket.isSocket());
  assert.equal(socket.uid,process.getuid());
  return privateSocket;
}

test('PostgreSQL: same account survives re-login; other account, duplicates and stale edits fail closed',
  {skip:process.env.EF399_LOCAL_PG_FIXTURE!=='1'},async(t)=>{
    const {Client}=await import('pg');
    // Fixed CI service or a strictly validated, self-owned disposable Unix fixture only.
    const host=await fixtureHost();
    const db=new Client({host,port:55439,database:'ef399_fixture',user:'ef399_fixture'});

    await db.connect();
    try {
      const identity=(await db.query('SELECT current_database() AS name, inet_server_addr() IS NULL AS unix')).rows[0];
      assert.equal(identity.name,'ef399_fixture');
      if (privateSocket!==undefined) assert.equal(identity.unix,true);
      await db.query('CREATE SCHEMA ef_quiz_account_dev');
      await db.query(`CREATE TABLE ef_quiz_account_dev.account(id uuid PRIMARY KEY);
        CREATE TABLE ef_quiz_account_dev.session(browser_digest text PRIMARY KEY,token_digest text NOT NULL,
          account_id uuid NOT NULL REFERENCES ef_quiz_account_dev.account(id),expires_at timestamptz NOT NULL)`);
      await db.query(await readFile(new URL('./path-observation.candidate.sql',import.meta.url),'utf8'));
      const owner='84be0c7a-e643-4c8e-8e32-f9cd3808ed3a', other='84be0c7a-e643-4c8e-8e32-f9cd3808ed3b';
      await db.query('INSERT INTO ef_quiz_account_dev.account VALUES ($1),($2)',[owner,other]);
      async function session(a,b,account){
        const browserDigest=a.repeat(64),sessionDigest=b.repeat(64);
        await db.query(`INSERT INTO ef_quiz_account_dev.session VALUES ($1,$2,$3,now()+interval '10 min')
          ON CONFLICT(browser_digest) DO UPDATE SET token_digest=excluded.token_digest`,[browserDigest,sessionDigest,account]);
        return {browserDigest,sessionDigest};
      }
      const first=await session('a','b',owner), outsider=await session('c','d',other);
      const store=createDevPathStore(db);
      const one={requestId:'8fbc554c-403f-4461-9857-3fcd64b38e04',patternKey:FIRST_PATTERN,summary:{context:'extra-task-assigned',reaction:'took-on-extra-work',followThrough:null}};
      const two={...one,requestId:'8fbc554c-403f-4461-9857-3fcd64b38e05'};
      assert.deepEqual(await store.recordObservation(first,one),{status:'path-disabled'});
      assert.deepEqual((await store.listPaths(first)).records,[]);
      await db.query('INSERT INTO ef_quiz_account_dev.chat_path_preference(account_id) VALUES ($1),($2)',[owner,other]);
      assert.deepEqual(await store.recordObservation(first,one),{status:'path-disabled'});
      await db.query('UPDATE ef_quiz_account_dev.chat_path_preference SET capture_enabled=true WHERE account_id IN ($1,$2)',[owner,other]);
      const saved=await store.recordObservation(first,one);
      assert.equal(saved.status,'saved');
      assert.equal(saved.hintAnchor,null);
      assert.deepEqual(await store.recordObservation(first,one),saved);
      assert.equal((await store.recordObservation(first,{...one,summary:{...one.summary,followThrough:'asked-about-ownership'}})).status,'conflict');
      assert.deepEqual((await store.listPaths(outsider)).records,[]);
      assert.equal((await store.recordObservation(outsider,{...two,priorId:saved.id})).priorId,null);
      const linked=await store.recordObservation(first,{...two,priorId:saved.id});
      assert.equal(linked.priorId,saved.id);
      assert.equal(linked.hintAnchor,two.requestId);
      assert.equal((await store.editNote(outsider,{id:saved.id,revision:1,note:'不可越界'})).status,'not-current');
      assert.deepEqual(await store.editNote(first,{id:saved.id,revision:1,note:'我可以先问问是否真的需要我。'}),{status:'updated',revision:2});
      assert.equal((await store.editNote(first,{id:saved.id,revision:1,note:'过时'})).status,'not-current');
      const relogged=await session('a','e',owner);
      assert.equal((await store.listPaths(first)).status,'login-required');
      const found=(await store.listPaths(relogged)).records;
      assert.equal(found.length,2);
      assert.equal(found[0].summary.response,'我先把额外的任务接了下来。');
      assert.equal(Object.hasOwn(found[0],'excerpt'),false);
      await assert.rejects(db.query(
        'UPDATE ef_quiz_account_dev.chat_path_observation SET summary=$1 WHERE id=$2',
        [JSON.stringify({...one.summary,raw:'不应保存的原句'}),saved.id]),{code:'23514'});
      assert.equal(found.find(r=>r.id===saved.id).note,'我可以先问问是否真的需要我。');
      const update={requestId:'8fbc554c-403f-4461-9857-3fcd64b38e06',id:saved.id,revision:2,
        summary:{...one.summary,followThrough:'asked-about-ownership'}};
      assert.equal((await store.continueObservation(outsider,update)).status,'not-current');
      assert.equal((await store.continueObservation(relogged,{...update,summary:{
        context:'meeting-no-reply',reaction:'questioned-own-words',followThrough:'asked-for-views'
      }})).status,'not-current');
      const changed=await store.continueObservation(relogged,update);
      assert.deepEqual(changed,{status:'updated',id:saved.id,revision:3});
      assert.deepEqual(await store.continueObservation(relogged,update),changed);
      assert.equal((await store.continueObservation(relogged,{...update,id:linked.id})).status,'not-current');
      const afterContinuation=(await store.listPaths(relogged)).records;
      assert.equal(afterContinuation.length,2);
      const same=afterContinuation.find(r=>r.id===saved.id);
      assert.equal(same.summary.followThrough,'后来我问清楚了这项任务由谁负责。');
      assert.equal(same.note,'我可以先问问是否真的需要我。');
      assert.equal((await store.unlinkObservation(outsider,{id:saved.id,revision:3})).status,'not-current');
      assert.equal((await store.unlinkObservation(relogged,{id:saved.id,revision:2})).status,'not-current');
      assert.deepEqual(await store.unlinkObservation(relogged,{id:saved.id,revision:3}),{status:'unlinked',revision:4});
      const afterUnlink=(await store.listPaths(relogged)).records.find(r=>r.id===saved.id);
      assert.equal(afterUnlink.unlinked,true);
      assert.equal(afterUnlink.note,same.note);
      assert.equal(afterUnlink.summary.followThrough,same.summary.followThrough);
      assert.equal((await store.recordObservation(relogged,{...two,priorId:saved.id})).hintAnchor,null);
      assert.equal((await store.recordObservation(relogged,{
        ...two,requestId:'8fbc554c-403f-4461-9857-3fcd64b38e07',priorId:saved.id,
      })).hintAnchor,null);
      await db.query('UPDATE ef_quiz_account_dev.chat_path_preference SET capture_enabled=false WHERE account_id=$1',[owner]);
      assert.equal((await store.recordObservation(relogged,{...two,requestId:'8fbc554c-403f-4461-9857-3fcd64b38e08'})).status,'path-disabled');
      assert.equal((await store.continueObservation(relogged,{...update,revision:4})).status,'path-disabled');
      assert.equal((await store.listPaths(relogged)).records.find(r=>r.id===saved.id).unlinked,true);
      await db.query('UPDATE ef_quiz_account_dev.session SET expires_at=now() WHERE browser_digest=$1',[relogged.browserDigest]);
      assert.equal((await store.listPaths(relogged)).status,'login-required');
      // Synthetic complete journey using the real store and dispatcher, no external provider.
      const demoOwner='84be0c7a-e643-4c8e-8e32-f9cd3808ed3c';
      await db.query('INSERT INTO ef_quiz_account_dev.account VALUES ($1)',[demoOwner]);
      const demoAuth=await session('d','f',demoOwner);
      const meet='开完会，最后那句话没人接。我还在想是不是我说错了。';
      const continued='还是刚才那场会，我后来直接问了大家怎么看。';
      const friend='朋友没回消息，我第一反应是自己是不是说错了。';
      const mint='明天我想买一盆薄荷。';
      const event={context:'meeting-no-reply',reaction:'questioned-own-words'};
      const examples=new Map([
        [meet,{summary:event,relation:'new-cue'}],
        [continued,{summary:{...event,followThrough:'asked-for-views'},relation:'same-event'}],
        [friend,{summary:{...event,context:'message-no-reply'},relation:'same-cue'}],
      ]);
      const getMeeting=async(auth)=>(await store.listPaths(auth)).records
        .find(item=>item.summary?.event==='会上发言后，没有收到回应。'&&!item.unlinked);
      let generated=0;
      const send=createDevAccountTurn({enabled:true,store,
        reserve:async(auth)=>(await store.listPaths(auth)).status==='signed-in'?'admitted':'login-required',
        generate:async(text)=>{generated++;return {reply:'我在听。',observation:examples.has(text)?
          {...examples.get(text),patternKey:FIRST_PATTERN,evidence:text}:null};},
        compare:async(auth)=>(await getMeeting(auth))?.id,
        resolveContinuation:async(auth)=>(await getMeeting(auth))??null,
      });
      const idFor=n=>'8fbc554c-403f-4461-9857-3fcd64b38e'+String(n).padStart(2,'0');
      let activeDemo=demoAuth;
      const url='/ceshi/api/auth/v1/chat-path';
      // Deliberately distinct fake cookie values; no production phone verification or SMS.
      const firstCookie='ef399_fixture=initial', secondCookie='ef399_fixture=rotated';
      const otherCookie='ef399_fixture=other';
      const fixtureSessions=new Map([[firstCookie,demoAuth],[otherCookie,outsider]]);
      const headers={host:'dev.douhaoyu.cn',origin:'https://dev.douhaoyu.cn','content-type':'application/json',cookie:firstCookie};
      const isSyntheticAccount=createFixtureAdmission({db,enabled:true,environment:'DEV'});
      assert.equal(await isSyntheticAccount(demoAuth),false);
      await db.query("INSERT INTO ef_quiz_account_dev.chat_path_fixture_account VALUES ($1,now()+interval '5 min')",[demoOwner]);
      assert.equal(await isSyntheticAccount(demoAuth),true);
      const resolveFixture=createOptedInFixtureResolver({db,enabled:true,environment:'DEV'});
      assert.equal(await resolveFixture(demoAuth),null); // Enrollment is not opt-in.
      assert.equal(await isSyntheticAccount(outsider),false);
      const dispatchPath=createDevPathTransport({enabled:true,store,authorizeFixtureAccount:isSyntheticAccount,syntheticTurn:{
        enabled:true,environment:'DEV',isSyntheticAccount,send,
      },resolveExistingSession:async cookie=>fixtureSessions.get(cookie)??null});
      let dispatch=composeQuizAndPath({enablePath:true,enableSyntheticTurn:true,dispatchPath,
        dispatchQuiz:async()=>({http:200,body:{status:'legacy-quiz'}})});
      const turnReq=(n,text,cookie=headers.cookie)=>({method:'POST',path:url+'/rehearse',headers:{...headers,cookie},
        rawBody:JSON.stringify({requestId:idFor(n),text,consent:true})});
      // Exercise real HTTP serialization through a disposable Unix socket: no TCP,
      // no systemd, no changes to the standing phone listener or existing DEV routes.
      const wireDir=await mkdtemp('/tmp/ef399-wire.');
      const socketPath=wireDir+'/http.sock';
      const wire=createServer(async(req,res)=>{
        try {
          assert.equal(req.socket.remoteAddress,undefined);
          const chunks=[];
          for await(const chunk of req) chunks.push(chunk);
          const result=await dispatch({method:req.method,path:req.url,headers:req.headers,
            rawBody:Buffer.concat(chunks).toString('utf8')},true);
          res.writeHead(result.http,result.headers);
          res.end(JSON.stringify(result.body));
        } catch {res.writeHead(500);res.end();}
      });
      t.after(async()=>{
        try {
          if(wire.listening) await new Promise(resolve=>{wire.close(resolve);wire.closeAllConnections();});
        } finally {await rm(wireDir,{recursive:true,force:true});}
      });
      wire.listen(socketPath);
      await once(wire,'listening');
      assert.equal(wire.address(),socketPath);
      function overSocket({method,path,headers,rawBody}) {
        return new Promise((resolve,reject)=>{
          const req=request({socketPath,method,path,headers:{...headers,connection:'close',
            ...(rawBody===undefined?{}:{'content-length':Buffer.byteLength(rawBody)})},agent:false},
            async(res)=>{
              try {
                const chunks=[];
                for await(const chunk of res) chunks.push(chunk);
                resolve({http:res.statusCode,headers:res.headers,body:JSON.parse(Buffer.concat(chunks).toString('utf8'))});
              } catch(e) {reject(e);}
            });
          req.setTimeout(3000,()=>req.destroy(new Error('private fixture HTTP timeout')));
          req.on('error',reject);
          req.end(rawBody);
        });
      }
      const turn=async(n,text)=>{
        const result=await overSocket(turnReq(n,text));
        assert.equal(result.http,200);
        assert.equal(result.headers['cache-control'],'no-store');
        return result.body;
      };
      assert.equal((await dispatch(turnReq(10,meet),false)).http,404);
      assert.equal((await overSocket(turnReq(10,meet,otherCookie))).http,404);
      assert.equal((await overSocket(turnReq(10,'随手输入的私人内容'))).http,404);
      assert.equal((await overSocket({method:'GET',path:'/ceshi/api/auth/v1/result',headers})).body.status,'legacy-quiz');
      assert.equal((await overSocket({method:'GET',path:url,headers:{host:headers.host}})).http,401);
      assert.equal(generated,0);
      assert.equal((await turn(10,meet)).status,'complete');
      assert.deepEqual((await store.listPaths(demoAuth)).records,[]);
      await db.query('INSERT INTO ef_quiz_account_dev.chat_path_preference VALUES ($1,true)',[demoOwner]);
      assert.deepEqual(await resolveFixture(demoAuth),{id:demoOwner,optedIn:true});
      assert.equal(await resolveFixture(outsider),null);
      assert.equal((await turn(11,meet)).hint,null);
      const original=await getMeeting(demoAuth);
      assert.equal((await turn(12,continued)).hint,null);
      assert.equal((await store.listPaths(demoAuth)).records.length,1);
      assert.deepEqual((await turn(13,friend)).hint,{anchor:idFor(13)});
      assert.equal((await turn(14,mint)).hint,null);
      assert.equal(generated,5);
      activeDemo=await session('d','9',demoOwner);
      assert.equal(await resolveFixture(demoAuth),null);
      assert.deepEqual(await resolveFixture(activeDemo),{id:demoOwner,optedIn:true});
      assert.equal((await store.listPaths(demoAuth)).status,'login-required');
      assert.equal((await dispatch({method:'GET',path:url,headers},false)).http,404);
      // The fixture's existing-session adapter mirrors logout and re-login:
      // the old cookie is discarded here, and its old DB digest was independently rejected above.
      assert.equal(fixtureSessions.delete(firstCookie),true);
      fixtureSessions.set(secondCookie,activeDemo);
      assert.equal((await overSocket({method:'GET',path:url,headers})).http,401);
      const crossAccount=await overSocket({method:'GET',path:url,headers:{...headers,cookie:otherCookie}});
      assert.deepEqual([crossAccount.http,crossAccount.body],[404,{status:'not-found'}]);
      const response=await overSocket({method:'GET',path:url,headers:{...headers,cookie:secondCookie}});
      assert.equal(response.http,200);
      assert.equal(response.headers['cache-control'],'no-store');
      assert.equal(response.body.records.length,2);
      assert.equal(response.body.records.find(z=>z.id===original.id).summary.followThrough,'后来我直接问了大家怎么看。');
      assert.equal(JSON.stringify(response.body).includes(continued),false);
      await db.query('UPDATE ef_quiz_account_dev.chat_path_fixture_account SET expires_at=now() WHERE account_id=$1',[demoOwner]);
      assert.equal(await resolveFixture(activeDemo),null);
      assert.equal((await overSocket({method:'GET',path:url,headers:{...headers,cookie:secondCookie}})).http,404);
      assert.equal((await store.listPaths(activeDemo)).records.length,2); // Ending access does not delete history.

      // Fresh fixture, existing private HTTP harness, no provider, no real account.
      const boundedOwner='84be0c7a-e643-4c8e-8e32-f9cd3808ed3d';
      const armedId='84be0c7a-e643-4c8e-8e32-f9cd3808ed3e';
      const boundedCookie='ef399_fixture=bounded', afterCookie='ef399_fixture=after';
      await db.query('INSERT INTO ef_quiz_account_dev.account VALUES ($1)',[boundedOwner]);
      const boundedAuth=await session('7','8',boundedOwner);
      fixtureSessions.set(boundedCookie,boundedAuth);
      await db.query("INSERT INTO ef_quiz_account_dev.chat_path_fixture_account VALUES ($1,now()+interval '5 min')",[boundedOwner]);
      const arm=wireDir+'/test-arm', claims=wireDir+'/test-claims';
      await mkdir(claims,{mode:0o700});
      const readArm=createOperatorWindowReader(arm,{operatorUid:process.getuid()});
      let boundedGenerated=0;
      function buildBounded() {
        const reserve=createStandingFixtureReservation({enabled:true,environment:'DEV',
          readArmedWindow:readArm,resolveEligibleFixture:resolveFixture,claim:createPrivateWindowClaim(claims)});
        const send=createDevAccountTurn({enabled:true,store,reserve,compare:async()=>null,generate:async text=>{
          boundedGenerated++;
          assert.equal(text,meet);
          return {reply:'固定验收回复。',observation:{patternKey:FIRST_PATTERN,summary:event,relation:'new-cue',evidence:text}};
        }});
        const dispatchPath=createDevPathTransport({enabled:true,store,authorizeFixtureAccount:isSyntheticAccount,
          resolveExistingSession:async cookie=>fixtureSessions.get(cookie)??null,
          syntheticTurn:{enabled:true,environment:'DEV',isSyntheticAccount,send}});
        return composeQuizAndPath({enablePath:true,enableSyntheticTurn:true,dispatchPath,
          dispatchQuiz:async()=>({http:200,body:{status:'legacy-quiz'}})});
      }
      dispatch=buildBounded();
      const getFor=cookie=>overSocket({method:'GET',path:url,headers:{...headers,cookie}});
      assert.deepEqual((await getFor(boundedCookie)).body.records,[]);
      assert.equal((await overSocket(turnReq(20,meet,boundedCookie))).http,409); // neither armed nor opted in
      await writeFile(arm,[armedId,boundedOwner,String(Date.now()+60_000)].join(' ')+'\n',{mode:0o600,flag:'wx'});
      assert.equal((await overSocket(turnReq(21,meet,boundedCookie))).http,409); // arm never replaces opt-in
      assert.equal(boundedGenerated,0);
      await db.query('INSERT INTO ef_quiz_account_dev.chat_path_preference VALUES ($1,true)',[boundedOwner]);
      assert.equal((await overSocket(turnReq(22,meet,boundedCookie))).http,200);
      const [createdRecord]= (await getFor(boundedCookie)).body.records;
      assert.ok(createdRecord?.id);
      assert.equal((await getFor(boundedCookie)).body.records.length,1);
      dispatch=buildBounded(); // same receipt storage, new runtime
      assert.equal((await overSocket(turnReq(23,meet,boundedCookie))).body.status,'already-attempted');
      const reauth=await session('7','6',boundedOwner);
      fixtureSessions.delete(boundedCookie);
      fixtureSessions.set(afterCookie,reauth);
      assert.equal((await getFor(boundedCookie)).http,401);
      assert.equal((await overSocket(turnReq(24,meet,afterCookie))).body.status,'already-attempted');
      assert.deepEqual((await getFor(afterCookie)).body.records.map(row=>row.id),[createdRecord.id]);
      assert.equal(boundedGenerated,1);
      console.log('EF399_BOUNDED_PRIVATE_HTTP_PATH_READBACK_PASS');


    } finally { await db.end(); }
  });
