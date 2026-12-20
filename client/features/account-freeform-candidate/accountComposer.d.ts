export type ComposerInput={text:string;requestId:string;consent:boolean};
export type ComposerResult={status:string;requestId?:string;reply?:string;hint?:{anchor:string}|null;pathStatus?:string};
export type ComposerMessage={requestId:string;text:string;reply:string;relatedHint?:true};
export type ComposerState={draft:string;messages:ComposerMessage[];status:string};
export function createAccountComposer(config:{
  send:(input:ComposerInput,signal:AbortSignal)=>Promise<ComposerResult>;
  newId:()=>string;
  update:(state:ComposerState)=>void;
}): Readonly<{
  edit:(draft:string)=>void;
  dispose:()=>void;
  reset:()=>void;
  submit:(consent:boolean)=>Promise<void>;
}>;
