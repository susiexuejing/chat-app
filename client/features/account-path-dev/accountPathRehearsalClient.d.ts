export interface AccountPathRow {
  id: string;
  createdAt: string;
  note: string;
  unlinked: boolean;
  revision: number;
  summary:{event:string;response:string;followThrough:string|null};
}
export type Failure = {status:'not-available'|'invalid-request'|'login-required'|'not-permitted'|'not-current'|'try-again'};
export function createAccountPathRehearsalClient(options:{
  enabled:boolean;environment:string;origin:string;request:(path:string,options:RequestInit)=>Promise<Response>;
}): {
  list(signal?:AbortSignal):Promise<{status:'signed-in';records:AccountPathRow[]}|Failure>;
};

export function createBrowserAccountPathRehearsal(options:{enabled:boolean;environment?:string;browser?:Window}):
  ReturnType<typeof createAccountPathRehearsalClient>;
