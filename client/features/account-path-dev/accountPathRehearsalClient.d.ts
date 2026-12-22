export interface AccountPathRow {
  id: string;
  createdAt: string;
  note: string;
  unlinked: boolean;
  revision: number;
  summary:{event:string;response:string;followThrough:string|null};
}
export type AccountPendingPathRow = Omit<AccountPathRow,'createdAt'> & {state:'pending'};
export type Failure = {status:'not-available'|'invalid-request'|'login-required'|'not-permitted'|'not-current'|'try-again'};
export function createAccountPathRehearsalClient(options:{
  enabled:boolean;environment:string;origin:string;request:(path:string,options:RequestInit)=>Promise<Response>;
}): {
  sendFixture(key:'tired'|'meeting'|'follow'|'friend'|'mint',requestId:string,signal?:AbortSignal):Promise<{status:'complete';reply:string;requestId:string;hint:{anchor:string}|null;pathStatus?:'not-saved'}|Failure>;
  list(signal?:AbortSignal):Promise<{status:'signed-in';records:AccountPathRow[];pendingRecords?:AccountPendingPathRow[];partial?:true;pendingPartial?:true}|Failure>;
  editNote(input:{id:string;revision:number;note:string},signal?:AbortSignal):Promise<{status:'updated';revision:number}|Failure>;
  unlink(input:{id:string;revision:number},signal?:AbortSignal):Promise<{status:'unlinked';revision:number}|Failure>;
};

export function createBrowserAccountPathRehearsal(options:{enabled:boolean;environment?:string;browser?:Window}):
  ReturnType<typeof createAccountPathRehearsalClient>;

