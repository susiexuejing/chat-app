import type {ChatHistoryClient} from './accountFreeformClient';
import type {ComposerMessage} from './accountComposer';
type ErrorStatus='login-required'|'not-permitted'|'not-available'|'not-current'|'try-again'|'cancelled'|'invalid-request';
export function restoreAccountThread(history:ChatHistoryClient,conversation:string,signal?:AbortSignal):Promise<
  {status:'ready'|'read-only';messages:ComposerMessage[];title:string} | {status:ErrorStatus}>;
