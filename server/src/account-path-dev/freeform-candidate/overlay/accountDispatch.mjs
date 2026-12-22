// Candidate adapter for the account listener, whose verified Unix request has `path`.
const BASE='/ceshi/api/auth/v1/chat-path';
const routes=new Map([[BASE,'GET'],[BASE+'/note','POST'],[BASE+'/unlink','POST']]);
const hidden=()=>({http:404,headers:{'Cache-Control':'no-store','Content-Type':'application/json; charset=utf-8'},
  body:{status:'not-found'}});
function inPathNamespace(value) {
  return typeof value==='string' &&
    (value===BASE || [BASE+'/',BASE+'?',BASE+'#'].some(prefix=>value.startsWith(prefix)));
}

/** This does not change the upstream path allowlist, mount routes, or read headers as privileges. */
export function composeQuizAndPath({dispatchQuiz,dispatchPath,enablePath=false,enableSyntheticTurn=false,enableAccountTurn=false}={}) {
  if (typeof dispatchQuiz!=='function'||(enablePath===true&&typeof dispatchPath!=='function')) {
    throw new TypeError('missing account dispatch');
  }
  return async function dispatch(req,verifiedIngress=false) {
    if (!inPathNamespace(req?.path)) return dispatchQuiz(req,verifiedIngress);
    const synthetic=enableSyntheticTurn===true&&req.path===BASE+'/rehearse'&&req.method==='POST';
    const freeform=enableAccountTurn===true&&(
      ([BASE+'/turn',BASE+'/turn/shown'].includes(req.path)&&req.method==='POST')||
      (req.path===BASE+'/preference'&&['GET','POST'].includes(req.method)));

    if (enablePath!==true || verifiedIngress!==true || (!synthetic&&!freeform&&routes.get(req.path)!==req.method)) return hidden();
    const {method,path,headers,rawBody,signal}=req;
    return dispatchPath({method,url:path,headers,rawBody,signal},true);
  };
}
