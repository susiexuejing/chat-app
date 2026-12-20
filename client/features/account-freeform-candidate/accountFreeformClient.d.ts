import type {ComposerInput,ComposerResult} from './accountComposer';
export type AccountFreeformClient = ((input:ComposerInput,signal?:AbortSignal)=>Promise<ComposerResult>) & {
  readCapturePreference:(signal?:AbortSignal)=>Promise<boolean|null>;
  setCapturePreference:(captureEnabled:boolean,signal?:AbortSignal)=>Promise<boolean|null>;
  acknowledgeShown:(requestId:string,signal?:AbortSignal)=>Promise<boolean>;
};
export function createAccountFreeformClient(config?:{
  enabled?:boolean;
  environment?:string;
  origin?:string;
  request?:(url:string,init:RequestInit)=>Promise<Pick<Response,'ok'|'status'|'json'>>;
}): AccountFreeformClient;

export function createBrowserAccountFreeform(config?:{
  enabled?:boolean;
  environment?:string;
  browser?:Pick<Window,'location'|'fetch'>;
}): AccountFreeformClient;
