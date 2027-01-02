import {createHash} from 'node:crypto';

const pinned='5c7f19c0873f922f8f588a5de58d14f23c50855f';
const anchor='    let closed=false;\n    return {enabled:true,dispatch:(req,trusted)=>closed||!c.active()?hidden(req):accountDispatch(req,trusted),';
const injection=`    if (standing && env.EF399_STANDING_GENERIC==='1' && typeof resolvePathCredentials==='function') {
      try {
        const {bindStandingAccountToOwner}=await import('../account-path-dev/freeform-candidate/paired-owner-bindings.mjs');
        const {preparePairedStandingDispatcher}=await import('../account-path-dev/freeform-candidate/preparePairedStandingDispatcher.mjs');
        const validUid=v=>typeof v==='string'&&/^[0-9]{1,9}$/.test(v)?Number(v):undefined;
        const enableCognition=env.EF421_DEV_COGNITION_ACCOUNT==='1';
        const cognitionFactory=enableCognition?(await import('../account-path-dev/freeform-candidate/cognition-v02/pilotCognitionRuntime.mjs')).makeDevPilotCognitionFactory({enabled:true,derivedReceiptEnabled:env.EF427_DEV_SHOWN_RECEIPT==='1',memoryChatEnabled:env.EF426_DEV_MEMORY_CHAT==='1',auditSyntheticReceipt:({receipts})=>{
          for(const receipt of receipts)console.info(JSON.stringify({event:'ef421.dev.cognition.receipt',...receipt}));
        }}):undefined;
        const owner=bindStandingAccountToOwner({enabled:true,environment:'DEV',enableCognition,
          ownerUid:validUid(env.EF399_STANDING_BUDGET_OWNER_UID),accountUid:process.getuid?.(),accountGid:process.getgid?.()});
        if(owner) {
          const transaction=async work=>{
            const connection=await db.connect();
            try{
              await connection.query('BEGIN');
              await connection.query("SET LOCAL lock_timeout='450ms'");
              const value=await work(connection);
              await connection.query('COMMIT');
              return value;
            } catch(error) {
              try{await connection.query('ROLLBACK');}catch{}
              throw error;
            } finally { connection.release(); }
          };
          const candidate=await preparePairedStandingDispatcher({enabled:true,environment:'DEV',db,transaction,
            dispatchQuiz:dispatch,resolveExistingSession:raw=>resolvePathCredentials(readDevAccountCredentials(raw)??{}),now,
            connectBudgetHandoff:owner.connectBudgetHandoff,verifyBudgetChannel:owner.verifyBudgetChannel,enableCognition,cognitionFactory,verifyCognitionBudgetChannel:owner.verifyCognitionBudgetChannel,historyEnabled:env.EF403_CHAT_HISTORY==='1'});
          if(candidate.ready===true)accountDispatch=candidate.dispatch;
        }
      } catch { /* Keep the current signed dispatcher and leave generic chat inactive. */ }
    }
    if (standing && env.EF427_DEV_PATTERN_UI==='1' && typeof resolvePathCredentials==='function') {
      try {
        const experiment=env.EF427_DEV_PATTERN_UI_EXPERIMENT;
        if(typeof experiment==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(experiment)){
          const {prepareDerivedPatternUi}=await import('../account-path-dev/freeform-candidate/cognition-v02/derivedAccountRuntime.mjs');
          const transaction=async work=>{
            const connection=await db.connect();
            try{await connection.query('BEGIN');await connection.query("SET LOCAL lock_timeout='450ms'");const result=await work(connection);await connection.query('COMMIT');return result;}
            catch(error){try{await connection.query('ROLLBACK');}catch{}throw error;}finally{connection.release();}
          };
          const surface=await prepareDerivedPatternUi({enabled:true,environment:'DEV',db,transaction,dispatchExisting:accountDispatch,
            resolveExistingSession:raw=>resolvePathCredentials(readDevAccountCredentials(raw)??{}),
            independentUiScope:true,checkTheory:async()=>false,
            verifyFictionalSource:async(_tx,auth,source)=>auth.experiment_id===experiment&&source.account_id===auth.account_id});
          // Independent read/edit permit, not provider owner readiness.
          if(surface.ready===true)accountDispatch=surface.dispatch;
        }
      }catch{/* Existing account and quiz routes stay available. */}
    }
`;

export function buildAccountRuntimeOverlay(source) {
 if(typeof source!=='string'||source.length>200000)return null;
 const bytes=Buffer.from(source,'utf8');
 // Verify a known Git blob for functional interoperability, not a security
 // primitive. Never accept a caller-selected digest or change a live file.
 const blob=createHash('sha1').update(Buffer.concat([Buffer.from('blob '+bytes.length),Buffer.from([0])])).update(bytes).digest('hex');
 if(blob!==pinned||source.split(anchor).length!==2)return null;
 return source.replace(anchor,injection+anchor);
}
