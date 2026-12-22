export type PathPreview={previewId:string;replyId:string;conversation:string;event:string;reaction:string;status:'unsaved'};
export type ComposerInput={text:string;requestId:string;consent:boolean};
export type ComposerResult={status:string;requestId?:string;reply?:string;pathStatus?:string;hint?:{anchor:string}|null;pathPreview?:PathPreview};
export type ComposerMessage={requestId:string;text:string;reply:string;relatedHint?:true;pathPreview?:PathPreview};
export type ComposerState={draft:string;messages:ComposerMessage[];status:string};
export function createAccountComposer(config:{
  send:(input:ComposerInput,signal:AbortSignal)=>Promise<ComposerResult>;
  newId:()=>string;update:(state:ComposerState)=>void;
}):{edit:(text:string)=>void;dispose:()=>void;reset:()=>void;submit:(consent:boolean)=>Promise<void>};
