// Candidate: explicit injection only. Importing this module starts no listener,
// reads no credential/configuration, opens no window and makes no provider request.
import {createDevAccountTurn} from './accountTurn.mjs';
import {BAILIAN_DEV_FIXTURE} from './bailianDevCompletion.candidate.mjs';
import {createOptedInFixtureResolver} from './fixtureAdmission.candidate.mjs';
import {createDevPathStore} from './pathStore.mjs';
import {createStandingFixtureReservation} from './standingFixtureReservation.candidate.mjs';
import {createSyntheticModelGenerator} from './syntheticModelGenerator.candidate.mjs';

export function createBoundedStandingFixtureSender({
  enabled=false,environment,db,readArmedWindow,claim,complete,onUsage,now=Date.now
}={}) {
  if(enabled!==true||environment!=='DEV') return undefined;
  if(typeof complete!=='function'||typeof onUsage!=='function')throw new TypeError('missing standing completion dependencies');
  const store=createDevPathStore(db);
  const resolveEligibleFixture=createOptedInFixtureResolver({enabled,environment,db});
  const reserve=createStandingFixtureReservation({enabled,environment,readArmedWindow,resolveEligibleFixture,claim,now});
  const generate=createSyntheticModelGenerator({enabled,environment,complete});
  const send=createDevAccountTurn({enabled,reserve,generate,store,onUsage,compare:async()=>null});
  return (verified,request,signal)=>request?.text===BAILIAN_DEV_FIXTURE?send(verified,request,signal):{status:'not-found'};
}
