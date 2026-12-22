import {composeFreeformAccountTurn} from './composeFreeformAccountTurn.mjs';
import {bindVisibleAccountContext} from './bindVisibleAccountContext.mjs';

// For the standing DEV listener only. The live runtime supplies the resolver,
// shared guard, and transaction; this composition opens no external resources.
export function composeVisibleFreeformAccount({
 enabled=false,environment,resolveScope,reserve,sendAdmitted,transaction,onUsage,now=Date.now
}={}) {
 if(enabled!==true||environment!=='DEV'||typeof resolveScope!=='function')return undefined;
 const context=bindVisibleAccountContext({resolveScope});
 const send=composeFreeformAccountTurn({enabled,environment,reserve,sendAdmitted,transaction,onUsage,now,
   readOwnedTurnContext:context.readOwnedTurnContext,readPreviousOwnedTurn:context.readPreviousOwnedTurn});
 if(!send)return undefined;
 return Object.freeze({accountTurn:context.wrapTurn(send),acknowledgeShown:context.acknowledgeShown});
}
