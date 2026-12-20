import type {ComposerInput,ComposerResult} from './accountComposer.mjs';
export function createAccountFreeformClient(config?:{
  enabled?:boolean;
  environment?:string;
  origin?:string;
  request?:(url:string,init:RequestInit)=>Promise<Pick<Response,'ok'|'status'|'json'>>;
}): (input:ComposerInput,signal?:AbortSignal)=>Promise<ComposerResult>;
