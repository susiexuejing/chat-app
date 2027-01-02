import React from 'react';
import renderer,{act,type ReactTestRenderer} from 'react-test-renderer';
import {AccountFreeformPanel,type AccountFreeformSend} from '../AccountFreeformPanel';
jest.mock('react-native',()=>{const R=require('react');const H=(n:string)=>({children,...p}:any)=>R.createElement(n,p,children);return{View:H('View'),Text:H('Text'),TextInput:H('TextInput'),Pressable:H('Pressable'),ScrollView:H('ScrollView'),Modal:H('Modal')};});
jest.mock('@/features/product-entry/ProductBrandMark',()=>({ProductBrandMark:()=>null,PRODUCT_BRAND:{name:'DOUHAOYUY'}}));
jest.mock('@/features/dev-journey/DevConversation',()=>({DevVisualIcon:()=>null}));
const conversation='00000000-0000-4000-8000-000000000001',requestId='00000000-0000-4000-8000-000000000002';
const messages=[{role:'user',content:'虚构恢复输入',position:'2',requestId},{role:'assistant',content:'虚构已提交回复',position:'3',requestId}];
const fixture=(readOnly=false,negotiated=true)=>{
 let resolveResume:(value:unknown)=>void=()=>undefined;
 const wait=new Promise(r=>resolveResume=r);
 const send=Object.assign(jest.fn(async()=>({status:'try-again'})),{startConversationStatus:jest.fn(async()=> 'ready'),acknowledgeShown:jest.fn(async()=>true),derivedReceiptRecoveryEnabled:negotiated,
 history:{current:()=>conversation,read:jest.fn(async()=>({status:'transcript',conversation,title:'虚构测试',items:messages,next:null,...(readOnly?{readOnly:true}:{})})),resume:jest.fn(()=>wait),latest:jest.fn(),list:jest.fn(),rename:jest.fn()}});
 return {send,resolveResume};
};
let tree:ReactTestRenderer;
beforeEach(()=>{(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;});
afterEach(async()=>{await act(async()=>{tree?.unmount();});});
test('no receipt at prefetch; after negotiated restored latest response actually renders, acknowledge once without sending',async()=>{
 const q=fixture();
 const newId=()=>requestId;
 await act(async()=>{tree=renderer.create(<AccountFreeformPanel send={q.send as unknown as AccountFreeformSend} newId={newId} initialConversation={conversation}/>);});
 expect(q.send.history.read).toHaveBeenCalledTimes(1);
 expect(q.send.history.resume).toHaveBeenCalledTimes(1);
 expect(q.send.acknowledgeShown).not.toHaveBeenCalled();
 expect(JSON.stringify(tree.toJSON())).not.toContain('虚构已提交回复');
 await act(async()=>{q.resolveResume({status:'ready'});});
 expect(JSON.stringify(tree.toJSON())).toContain('虚构已提交回复');
 expect(q.send.acknowledgeShown).toHaveBeenCalledTimes(1);
 expect(q.send.acknowledgeShown).toHaveBeenCalledWith(requestId,expect.anything());
 expect(q.send).not.toHaveBeenCalled();
});
test('read-only restored history displays without negotiation, new acknowledgment or send',async()=>{
 const q=fixture(true,true);
 await act(async()=>{tree=renderer.create(<AccountFreeformPanel send={q.send as unknown as AccountFreeformSend} newId={()=>requestId} initialConversation={conversation}/>);});
 expect(JSON.stringify(tree.toJSON())).toContain('虚构已提交回复');
 expect(q.send.history.resume).not.toHaveBeenCalled();
 expect(q.send.acknowledgeShown).not.toHaveBeenCalled();expect(q.send).not.toHaveBeenCalled();
});
test('active restored history without independently negotiated recovery does not emit shown',async()=>{
 const q=fixture(false,false);
 await act(async()=>{tree=renderer.create(<AccountFreeformPanel send={q.send as unknown as AccountFreeformSend} newId={()=>requestId} initialConversation={conversation}/>);});
 await act(async()=>{q.resolveResume({status:'ready'});});
 expect(JSON.stringify(tree.toJSON())).toContain('虚构已提交回复');
 expect(q.send.acknowledgeShown).not.toHaveBeenCalled();expect(q.send).not.toHaveBeenCalled();
});
