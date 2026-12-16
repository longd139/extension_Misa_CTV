const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const Context = require('./content/pos-customer-context.js');
const Stocktake = require('./content/stocktake-main.js');

for (const frame of [
  { origin: 'null', location: { origin: 'null', hostname: '' } },
  { origin: 'null', location: { origin: 'https://cobedenim.mshopkeeper.vn', hostname: 'cobedenim.mshopkeeper.vn' } },
  { origin: 'null', location: { origin: 'https://offsite.pinterest.com', hostname: 'offsite.pinterest.com' } },
  { origin: 'file://', location: { origin: 'null', hostname: '' } }
]) {
  test('opaque/non-HTTP frame does not start bridges: '+frame.location.origin+' / '+frame.origin, () => {
    let messages=0, listeners=0;
    const win = {...frame, postMessage(){messages++; throw Error('Must not message opaque frame');},addEventListener(){listeners++;}};
    for (const file of ['content/content.js','content/injected.js','content/stocktake-ui.js']) {
      vm.runInNewContext(fs.readFileSync(__dirname+'/'+file,'utf8'),{window:win,location:win.location});
    }
    Context.install(win); Stocktake.install(win);
    assert.equal(messages,0);assert.equal(listeners,0);
    assert.equal(win.__CTV_EXTENSION_LOADED__,undefined);
    assert.equal(win.__CTV_INJECTOR_LOADED__,undefined);
  });
}

test('valid same-origin frame still answers customer requests, rejects unrelated sources',()=>{
  const listeners=[], messages=[];
  const win={origin:'https://cobedenim.mshopkeeper.vn',location:{origin:'https://cobedenim.mshopkeeper.vn'},
    document:{querySelector:()=>null},addEventListener:(type,fn)=>listeners.push(fn),postMessage:(data,target)=>messages.push({data,target})};
  Context.install(win);
  const request={type:'__CTV_READ_SELECTED_CUSTOMER__',requestId:'synthetic'};
  listeners[0]({source:win,origin:win.origin,data:request});
  listeners[0]({source:{},origin:win.origin,data:request});
  listeners[0]({source:win,origin:'https://unrelated.example',data:request});
  assert.equal(messages.length,1);assert.equal(messages[0].target,win.origin);
});
