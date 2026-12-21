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
  enabled=false, environment, db, dispatchQuiz, resolveExistingSession, sendSyntheticTurn, accountTurn, acknowledgeShown, accountConversation, freeformEnabled=false
}={}) {
  const closed=()=>composeQuizAndPath({dispatchQuiz});
  if (enabled!==true||environment!=='DEV') return closed();
  if (typeof resolveExistingSession!=='function') return closed();
  const {status}=await preflightDevAccountPath({db,enabled,environment});
  if (status!=='ready') return closed();
  const authorizeFixtureAccount=createFixtureAdmission({db,enabled,environment});
  const scoped=typeof accountConversation==='function';
  const enableSyntheticTurn=freeformEnabled!==true&&typeof sendSyntheticTurn==='function';
  let enableAccountTurn=false;
  if (freeformEnabled===true && (scoped || typeof accountTurn==='function')) enableAccountTurn=await verifyFreeformSchema(db);
  const baseStore=createDevPathStore(db);
  const store=enableAccountTurn?{...baseStore,listPaths:createListCorrectedPathsPg(db)}:baseStore;
  const capturePreference=createAccountCapturePreference({enabled:enableAccountTurn,environment,db});
  const dispatchPath=createDevPathTransport({enabled:true,resolveExistingSession,authorizeFixtureAccount,
    store,enableAccountTurn,accountTurn,acknowledgeShown,capturePreference,
    ...(scoped?{accountConversation}:{}),
    ...(enableSyntheticTurn?{syntheticTurn:{enabled:true,environment,
      isSyntheticAccount:authorizeFixtureAccount,send:sendSyntheticTurn}}:{}),
  });
  return composeQuizAndPath({dispatchQuiz,dispatchPath,enablePath:true,enableSyntheticTurn,enableAccountTurn});
}
