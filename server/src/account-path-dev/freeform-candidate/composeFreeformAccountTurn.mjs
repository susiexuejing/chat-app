import {createDevAccountTurn} from './overlay/accountTurn.mjs';
import {createAccountReplyAdapter} from './accountReplyAdapter.mjs';
import {createSaveDatedMeeting} from './saveDatedMeeting.mjs';
import {createCorrectDatedMeetingPg} from './correctDatedMeetingPg.mjs';

// Composition only. The standing runtime supplies the verified account/session,
// shared durable budget gate, validated transport, display-confirmed history
// and its existing PG pool. This module does not read settings or open network.
export function composeFreeformAccountTurn({
 enabled=false, environment, reserve, sendAdmitted, readOwnedTurnContext,
 readPreviousOwnedTurn, transaction, onUsage, now=Date.now,
}={}) {
 if(enabled!==true||environment!=='DEV')return undefined;
 if(![reserve,sendAdmitted,readOwnedTurnContext,readPreviousOwnedTurn,transaction,onUsage,now]
   .every(fn=>typeof fn==='function'))return undefined;
 const generate=createAccountReplyAdapter({enabled:true,sendAdmitted,readOwnedTurnContext});
 return createDevAccountTurn({enabled:true,enableExplicitCorrection:true,reserve,generate,onUsage,now,
   compare:async()=>null,
   store:{async recordObservation(){return {status:'path-disabled'};}},
   saveDatedObservation:createSaveDatedMeeting(transaction),
   applyCorrection:createCorrectDatedMeetingPg(transaction),readPreviousOwnedTurn,
 });
}
