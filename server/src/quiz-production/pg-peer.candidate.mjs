import {createRequire} from 'node:module';
import {productionTarget} from './bootstrap.candidate.mjs';

const load=createRequire(new URL('./pg-deps/package.json',import.meta.url));
const PIN='8.17.2';
const refusePasswordAuth=async()=>{throw new Error('local peer authentication required');};

// This returns a factory for the local production peer only. It does not
// open a connection on import, apply a migration, or use a DEV credential.
export function createProductionPeerConnector({env=process.env,loadModule=load}={}){
 if(Object.keys(env).some(key=>key.startsWith('PG')||
    /^EF_QUIZ_(?:DEV|ACCOUNT_MODE)/.test(key)))throw new Error('unexpected database overrides');
 return async function connectPeer(target){
  if(target!==productionTarget)throw new Error('unexpected production target');
  if(loadModule('pg/package.json')?.version!==PIN)throw new Error('unexpected PostgreSQL client');
  const {Pool}=loadModule('pg');
  return new Pool({host:target.host,port:target.port,database:target.database,user:target.user,
   ssl:false,
   password: refusePasswordAuth,
   max:3,connectionTimeoutMillis:2000,idleTimeoutMillis:10000,
   statement_timeout:2000,query_timeout:2500,application_name:'ef-ceshi-production'});
 };
}
