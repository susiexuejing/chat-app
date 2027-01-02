import type {Server} from 'node:net';
export function bindStandingDerivedBudgetOwner(options:{
 enabled:boolean;environment:string;ownerUid:number;accountUid:number;workerUid:number;workerGid:number;server:Server;
 getApprovedBackgroundConfig:(owner:string,job:string,purpose:string)=>unknown;
 reserveJobOnce:(scope:{owner:string;job_id:string;purpose:string;provider_request_id:string})=>Promise<boolean>;
 guardedDispatch:(...args:any[])=>any;dispatchProvider:(...args:any[])=>any;verifyBackgroundReadiness:()=>boolean|Promise<boolean>;
}):{ready:boolean}|undefined;
