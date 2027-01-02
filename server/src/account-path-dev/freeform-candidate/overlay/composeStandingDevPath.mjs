import {createAccountCapturePreference} from '../accountCapturePreference.mjs';
// Intended injection point for the existing standing DEV account listener.
// No environment reads, listener, database connection, grant, migration, or SMS.
import {composeQuizAndPath} from './accountDispatch.mjs';
import {preflightDevAccountPath} from '../../devAccountPreflight.candidate.mjs';
import {createFixtureAdmission} from '../../fixtureAdmission.candidate.mjs';
import {createDevPathStore} from '../../pathStore.mjs';
import {createListCorrectedPathsPg} from '../listCorrectedPathsPg.mjs';
import {verifyFreeformSchema} from '../freeformSchemaReady.mjs';
import {createDevPathTransport} from './pathTransport.mjs';

export async function composeStandingDevPath({
  enabled=false, environment, db, dispatchQuiz, resolveExistingSession, sendSyntheticTurn, accountTurn, acknowledgeShown, accountConversation, freeformEnabled=false, genericRequested=false, bindGenericStanding,enableCognitionRetry=false
}={}) {
  const closed=()=>composeQuizAndPath({dispatchQuiz});
  if (enabled!==true||environment!=='DEV') return closed();
  if (typeof resolveExistingSession!=='function') return closed();
  const {status}=await preflightDevAccountPath({db,enabled,environment});
  if (status!=='ready') return closed();
  const authorizeFixtureAccount=createFixtureAdmission({db,enabled,environment});
  if(genericRequested===true) {
    // Explicit generic activation must never fall back to the paid fixed rehearsal.
    if(freeformEnabled!==true||typeof accountConversation!=='function'||
       typeof bindGenericStanding!=='function')return closed();
    const baseStore=createDevPathStore(db);
    const capturePreference=createAccountCapturePreference({enabled:true,environment,db});
    const bindStore=store=>createDevPathTransport({enabled:true,resolveExistingSession,authorizeFixtureAccount,
       store,enableAccountTurn:true,accountConversation,capturePreference,enableCognitionRetry});
    try{
      const prepared=await bindGenericStanding({baseStore,bindStore,
        dispatchStanding:bindStore(baseStore),resolveExistingSession,authorizeFixtureAccount});
      if(prepared?.ready!==true||typeof prepared.dispatch!=='function')return closed();
      return composeQuizAndPath({dispatchQuiz,dispatchPath:prepared.dispatch,
         enablePath:true,enableSyntheticTurn:false,enableAccountTurn:true});
    }catch{return closed();}
  }

  const scoped=typeof accountConversation==='function';
  const enableSyntheticTurn=freeformEnabled!==true&&typeof sendSyntheticTurn==='function';
  let enableAccountTurn=false;
  if (freeformEnabled===true && (scoped || typeof accountTurn==='function')) enableAccountTurn=await verifyFreeformSchema(db);
  const baseStore=createDevPathStore(db);
  const store=enableAccountTurn?{...baseStore,listPaths:createListCorrectedPathsPg(db)}:baseStore;
  const capturePreference=createAccountCapturePreference({enabled:enableAccountTurn,environment,db});
  const dispatchPath=createDevPathTransport({enabled:true,resolveExistingSession,authorizeFixtureAccount,
    store,enableAccountTurn,accountTurn,acknowledgeShown,capturePreference,enableCognitionRetry,
    ...(scoped?{accountConversation}:{}),
    ...(enableSyntheticTurn?{syntheticTurn:{enabled:true,environment,
      isSyntheticAccount:authorizeFixtureAccount,send:sendSyntheticTurn}}:{}),
  });
  return composeQuizAndPath({dispatchQuiz,dispatchPath,enablePath:true,enableSyntheticTurn,enableAccountTurn});
}
