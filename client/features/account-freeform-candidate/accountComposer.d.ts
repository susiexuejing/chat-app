export type PathPreview={previewId:string;replyId:string;conversation:string;event:string;reaction:string;status:'unsaved'};
export type ComposerInput={text:string;requestId:string;consent:boolean;retryOfRequestId?:string};
export type ComposerResult={status:string;requestId?:string;reply?:string;pathStatus?:string;historyStatus?:'not-saved';hint?:{anchor:string}|null;pathPreview?:PathPreview};
export type ComposerOutgoing={id:string;text:string;consent:boolean;status:'pending'|'failed'|'timed-out'|'login-required'|'limited'|'not-current'|'not-permitted'|'not-available'};
export type ComposerMessage={id:string;requestId:string;text:string;reply:string;restored?:true;relatedHint?:true;pathPreview?:PathPreview};
export type ComposerState={draft:string;messages:ComposerMessage[];outgoing:ComposerOutgoing|null;status:string};
export function createAccountComposer(config:{
  send:(input:ComposerInput,signal:AbortSignal)=>Promise<ComposerResult>;
  newId:()=>string;timeoutMs?:number;cognitionRetryEnabled?:boolean|(()=>boolean);update:(state:ComposerState)=>void;
}):{edit:(text:string)=>void;park:(settled:(status:string)=>void)=>boolean;dispose:()=>void;reset:()=>void;restore:(messages:ComposerMessage[])=>void;submit:(consent:boolean)=>Promise<void>;retry:()=>Promise<void>};

export function canRetryAccountSend(status:string|undefined):boolean;
