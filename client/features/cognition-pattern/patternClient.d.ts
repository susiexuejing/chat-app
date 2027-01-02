export type Failure={status:'not-available'|'not-permitted'|'login-required'|'not-current'|'invalid-request'|'try-again'};
export type CognitionPattern={pattern_id:string;name:string;description:string;uncertainty:string;pattern_revision:number;independent_count:number;discussion_count:number;user_state:'unseen'|'accepted'|'corrected'};
export type CognitionPath={path_id:string;incident_id:string;discussion_date:string;event_date:string|null;excerpt:string;evidence_role:'support'|'counter';entry_type:'EXPERIENCE_DISCUSSION'};
export type Version={revision:number;permission_epoch:number};
export type PatternList={status:'ready';items:CognitionPattern[];partial:boolean}&Version;
export type PatternDetail={status:'ready';pattern_id:string;name:string;pattern_revision:number;items:CognitionPath[];partial:boolean}&Version;
export type PatternUpdate={operation:'rename'|'accept'|'reject'|'withdraw';pattern_id:string;expected_revision:number;permission_epoch:number;base_pattern_revision:number;name?:string};
export interface PatternClient {list(signal?:AbortSignal):Promise<PatternList|Failure>;detail(pattern_id:string,signal?:AbortSignal):Promise<PatternDetail|Failure>;edit(input:PatternUpdate,signal?:AbortSignal):Promise<({status:'updated';pattern_revision:number}&Version)|Failure>}
export function createBrowserPatternClient(input:{enabled:boolean;environment?:string;browser:Window}):PatternClient;
