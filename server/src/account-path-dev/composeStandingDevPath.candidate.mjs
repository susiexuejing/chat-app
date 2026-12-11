// Intended injection point for the existing standing DEV account listener.
// No environment reads, listener, database connection, grant, migration, or SMS.
import {composeQuizAndPath} from './accountDispatch.candidate.mjs';
import {preflightDevAccountPath} from './devAccountPreflight.candidate.mjs';
import {createFixtureAdmission} from './fixtureAdmission.candidate.mjs';
import {createDevPathStore} from './pathStore.mjs';
import {createDevPathTransport} from './pathTransport.mjs';

export async function composeStandingDevPath({
  enabled=false, environment, db, dispatchQuiz, resolveExistingSession, sendSyntheticTurn
}={}) {
  const closed=()=>composeQuizAndPath({dispatchQuiz});
  if (enabled!==true||environment!=='DEV') return closed();
  if (typeof resolveExistingSession!=='function') return closed();
  const {status}=await preflightDevAccountPath({db,enabled,environment});
  if (status!=='ready') return closed();
  const authorizeFixtureAccount=createFixtureAdmission({db,enabled,environment});
  const enableSyntheticTurn=typeof sendSyntheticTurn==='function';
  const dispatchPath=createDevPathTransport({enabled:true,resolveExistingSession,authorizeFixtureAccount,
    store:createDevPathStore(db),
    ...(enableSyntheticTurn?{syntheticTurn:{enabled:true,environment,
      isSyntheticAccount:authorizeFixtureAccount,send:sendSyntheticTurn}}:{}),
  });
  return composeQuizAndPath({dispatchQuiz,dispatchPath,enablePath:true,enableSyntheticTurn});
}
