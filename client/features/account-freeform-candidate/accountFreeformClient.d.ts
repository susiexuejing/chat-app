import type {ComposerInput,ComposerResult} from './accountComposer';
export type ChatHistorySummary={conversation:string;title:string;updatedAt:string};
export type ChatHistoryCursor={id:string;updatedAt:string};
export type ChatHistoryMessage={role:'user'|'assistant';content:string;position:string;requestId:string};
type HistoryFailure={status:'invalid-request'|'login-required'|'not-permitted'|'not-available'|'not-current'|'try-again'|'cancelled'};
export type ChatHistoryClient={
  current:()=>string|null;
  resume:(conversation:string,through:string,signal?:AbortSignal)=>Promise<{status:'ready'}|HistoryFailure>;
  latest:(signal?:AbortSignal)=>Promise<{status:'latest';thread:ChatHistorySummary|null}|HistoryFailure>;
  list:(before:ChatHistoryCursor|null,signal?:AbortSignal)=>Promise<{status:'history';items:ChatHistorySummary[];next:ChatHistoryCursor|null}|HistoryFailure>;
  read:(conversation:string,after:string|null,signal?:AbortSignal)=>Promise<{status:'transcript';conversation:string;title:string;items:ChatHistoryMessage[];next:string|null;readOnly?:true}|HistoryFailure>;
  rename:(conversation:string,title:string,signal?:AbortSignal)=>Promise<{status:'renamed';conversation:string;title:string}|HistoryFailure>;
};
export type AccountFreeformClient = ((input:ComposerInput,signal?:AbortSignal)=>Promise<ComposerResult>) & {
  history?:ChatHistoryClient;
  cognitionRetryEnabled?:boolean;
  derivedReceiptRecoveryEnabled?:boolean;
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
  cognitionRetryEnabled?:boolean;
  environment?:string;
  origin?:string;
  request?:(url:string,init:RequestInit)=>Promise<Pick<Response,'ok'|'status'|'json'>>;
}): AccountFreeformClient;

export function createBrowserAccountFreeform(config?:{
  enabled?:boolean;
  threadAware?:boolean;
  previewsEnabled?:boolean;
  cognitionRetryEnabled?:boolean;
  environment?:string;
  browser?:Pick<Window,'location'|'fetch'>;
}): AccountFreeformClient;
