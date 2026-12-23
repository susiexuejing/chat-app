import type {ComposerInput,ComposerResult} from './accountComposer';
export type AccountFreeformClient = ((input:ComposerInput,signal?:AbortSignal)=>Promise<ComposerResult>) & {
  startConversation?:(signal?:AbortSignal)=>Promise<boolean>;
  startConversationStatus?:(signal?:AbortSignal)=>Promise<'ready'|'login-required'|'not-permitted'|'not-available'|'not-current'|'try-again'|'cancelled'>;
  readCapturePreference:(signal?:AbortSignal)=>Promise<boolean|null>;
  setCapturePreference:(captureEnabled:boolean,signal?:AbortSignal)=>Promise<boolean|null>;
  acknowledgeShown:(requestId:string,signal?:AbortSignal)=>Promise<boolean>;
  acknowledgePreview?:(previewId:string,signal?:AbortSignal)=>Promise<boolean>;
  confirmPreview?:(previewId:string,signal?:AbortSignal)=>Promise<"saved"|"check-saved"|"not-current">;
  skipPreview?:(previewId:string)=>void;
};
export function createAccountFreeformClient(config?:{
  enabled?:boolean;
  threadAware?:boolean;
  previewsEnabled?:boolean;
  environment?:string;
  origin?:string;
  request?:(url:string,init:RequestInit)=>Promise<Pick<Response,'ok'|'status'|'json'>>;
}): AccountFreeformClient;

export function createBrowserAccountFreeform(config?:{
  enabled?:boolean;
  threadAware?:boolean;
  previewsEnabled?:boolean;
  environment?:string;
  browser?:Pick<Window,'location'|'fetch'>;
}): AccountFreeformClient;
