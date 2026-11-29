// UI regressions using the real inline script and a small DOM/network harness.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const source = fs.readFileSync(__dirname + '/index.html', 'utf8').match(/<script>([\s\S]*?)<\/script>/)[1];
const sample = () => ({id:'order-1',version:1,fields:{qty:50,product:'shirts',price:'350.75'},evidence:{},questions:[],money:null,status:'awaiting_approval',approvals:{buyer:null,seller:null},history:[{n:1,why:'Created',approved:[],valid:true}],summary:'Delivery: 5 December, Market Road. Balance in 15 days.',readback:'Complete spoken order',links:{buyer:'buyer-token',seller:'seller-token'},owner_token:'owner-token'});
const flush = async () => {for(let n=0;n<6;n++)await new Promise(r=>setImmediate(r))};
function browser({search='',storage=new Map(),state=sample()}={}) {
 const nodes=new Map(),handlers={},requests=[],errors=[],speech=[];
 function node(id){return {id,value:'',dataset:{},textContent:'',hidden:false,html:'',children:[],attributes:{},setAttribute(k,v){this.attributes[k]=v},focus(){this.focused=true},get innerHTML(){return this.html},set innerHTML(value){this.html=value;for(const child of this.children)nodes.delete(child);this.children=[];for(const match of value.matchAll(/\bid="([^"]+)"/g)){const child=node(match[1]);if(child.id==='lang')child.value='en-IN';nodes.set(child.id,child);this.children.push(child.id)}}}}
 for(const id of ['app','err','mode','newo'])nodes.set(id,node(id));
 let failApproval=false,failAnswer=false;
 const sandbox={URLSearchParams,console,location:{search,origin:'http://localhost'},localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)},document:{getElementById:id=>nodes.get(id)||null,addEventListener:(type,handler)=>handlers[type]=handler},SpeechSynthesisUtterance:function(text){this.text=text},speechSynthesis:{getVoices:()=>[{lang:'hi-IN'}],cancel(){},speak:u=>speech.push(u)},fetch:async(url,options={})=>{
  requests.push({url,...options});let data,status=200;
  if(url==='/api/mode')data={mode:'keyless',ai:'AI off',key:'key not set'};
  else if(url==='/api/orders'&&options.method==='POST')data=structuredClone(state);
  else if(url.endsWith('/approve')){if(failApproval){state.version++;status=409;data={detail:'The order changed. Refresh and review.'};failApproval=false}else{state.approvals.buyer='approved';data={...state,role:'buyer'}}}
  else if(url.includes('/api/t/'))data={...state,role:'buyer'};
  else if((url.endsWith('/answer')||url.endsWith('/correct'))&&failAnswer){status=422;data={detail:'Choose a date or enter an exact date, such as 5 December 2026.'};failAnswer=false}
  else if(url.endsWith('/answer')||url.endsWith('/correct')){state.version++;const body=JSON.parse(options.body);if(body.field){state.fields[body.field]=body.value;state.questions=state.questions.filter(q=>q.k!==body.field)}data=structuredClone(state)}
  else if(url.startsWith('/api/orders/'))data=structuredClone(state);
  else throw Error('Unexpected URL '+url);
  return {ok:status===200,status,json:async()=>data};
 }};
 sandbox.window=sandbox;
 vm.createContext(sandbox);vm.runInContext(source,sandbox);
 return {nodes,requests,storage,speech,state,errors,failNextAnswer(){failAnswer=true},async submit(k){handlers.submit({target:{dataset:{answer:k}},preventDefault(){}});await flush()},changeInput(id,value){handlers.change({target:{dataset:{fill:id},value}})},failNextApproval(){failApproval=true},async click(id,dataset={}){handlers.click({target:{closest:()=>({id,dataset})}});await flush()}};
}
(async()=>{
 const b=browser();await flush();
 b.nodes.get('src').value='50 shirts at Rs. 350.75';b.nodes.get('lang').value='hi-IN';
 await b.click('go');
 assert.match(b.nodes.get('app').innerHTML,/Edit any order field/);
 assert.match(b.nodes.get('app').innerHTML,/buyer-token/);
 assert.equal(JSON.parse(b.storage.get('dealproof.orders'))[0].owner_token,'owner-token');
 await b.click('refresh');assert.equal(b.requests.at(-1).headers.Authorization,'Bearer owner-token');
 b.nodes.get('editfield').value='address';b.nodes.get('editvalue').value='12 M.G. Road';await b.click('editb');
 assert.equal(b.state.fields.address,'12 M.G. Road');assert.equal(b.requests.at(-1).headers.Authorization,'Bearer owner-token');
 await b.click('rbb');assert.equal(b.speech.at(-1).lang,'hi-IN');assert.equal(b.speech.at(-1).text,'Complete spoken order');
 const reloaded=browser({storage:b.storage,state:b.state});await flush();
 assert.match(reloaded.nodes.get('app').innerHTML,/order-1/);assert.match(reloaded.nodes.get('app').innerHTML,/seller-token/);
 assert.equal(reloaded.requests.find(r=>r.url==='/api/orders/order-1').headers.Authorization,'Bearer owner-token');
 await reloaded.click('newo');assert.ok(reloaded.nodes.has('src'));assert.match(reloaded.nodes.get('app').innerHTML,/Saved orders/);
 await reloaded.click('',{open:'0'});assert.match(reloaded.nodes.get('app').innerHTML,/order-1/);
 const party=browser({search:'?t=buyer-token',storage:b.storage});await flush();assert.equal(party.nodes.get('newo').hidden,true);
 party.failNextApproval();await party.click('ap');
 const post=party.requests.find(r=>r.url.endsWith('/approve'));assert.equal(JSON.parse(post.body).version,1);assert.equal(post.headers.Authorization,undefined);
 assert.match(party.nodes.get('err').textContent,/order changed/);assert.match(party.nodes.get('app').innerHTML,/Approve version 2/);
 await party.click('tabo');assert.match(party.nodes.get('app').innerHTML,/You are the buyer/);
 const incomplete=sample();incomplete.questions=[{k:'delivery',t:'What is the exact delivery date?'},{k:'balance',t:'When is the balance payment due?'}];
 const form=browser({state:incomplete});await flush();form.nodes.get('src').value='Order';await form.click('go');
 assert.match(form.nodes.get('app').innerHTML,/type="date"/);assert.match(form.nodes.get('app').innerHTML,/Choose payment terms/);
 form.nodes.get('a-delivery').value='Monday';form.nodes.get('a-balance').value='in 15 days';form.failNextAnswer();await form.submit('delivery');
 assert.equal(form.nodes.get('a-delivery').value,'Monday');assert.match(form.nodes.get('error-delivery').textContent,/exact date/);
 assert.equal(form.nodes.get('a-delivery').attributes['aria-invalid'],'true');assert.equal(form.nodes.get('a-delivery').focused,true);
 form.changeInput('a-delivery','2026-12-05');await form.submit('delivery');
 assert.equal(form.state.fields.delivery,'2026-12-05');assert.equal(form.nodes.get('a-balance').value,'in 15 days');
 await form.submit('balance');assert.equal(form.state.fields.balance,'in 15 days');assert.equal(form.state.questions.length,0);
 const broken=browser({storage:new Map([['dealproof.orders','{bad json']])});await flush();assert.ok(broken.nodes.has('src'));
 console.log('UI regressions passed: create, private edits, read-back language, reload recovery, saved orders, stale approval, party navigation, corrupt storage.');
})().catch(error=>{console.error(error);process.exitCode=1});
