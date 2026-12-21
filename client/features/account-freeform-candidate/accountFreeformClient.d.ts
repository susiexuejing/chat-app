import type {ComposerInput,ComposerResult} from './accountComposer';
export type AccountFreeformClient = ((input:ComposerInput,signal?:AbortSignal)=>Promise<ComposerResult>) & {
  startConversation?:(signal?:AbortSignal)=>Promise<boolean>;
  readCapturePreference:(signal?:AbortSignal)=>Promise<boolean|null>;
  setCapturePreference:(captureEnabled:boolean,signal?:AbortSignal)=>Promise<boolean|null>;
  acknowledgeShown:(requestId:string,signal?:AbortSignal)=>Promise<boolean>;
};
export function createAccountFreeformClient(config?:{
  enabled?:boolean;
  threadAware?:boolean;
  environment?:string;
  origin?:string;
  request?:(url:string,init:RequestInit)=>Promise<Pick<Response,'ok'|'status'|'json'>>;
}): AccountFreeformClient;

export function createBrowserAccountFreeform(config?:{
  enabled?:boolean;
  threadAware?:boolean;
  environment?:string;
  browser?:Pick<Window,'location'|'fetch'>;
}): AccountFreeformClient;
