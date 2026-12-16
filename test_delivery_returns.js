const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const Domain = require('./partial-delivery/domain.js');
const Store = require('./partial-delivery/store.js');
const Lines = require('./partial-delivery/line-tools.js');
const tenant = {companyCode:'cobedenim',branchId:'TEST'};
const actor = {name:'Synthetic tester',userId:'TEST',source:'manual_input'};
const tick = () => new Promise(resolve=>setImmediate(resolve));

async function fixture(shipping={}) {
  const repo=Store.createRepository(Store.createMemoryStorageEngine());
  let result=await repo.createTracking({tenant,actor,operationId:'create',invoiceData:{
    FooterSAInvoiceDetail:[{RefID:'RET',RefNo:'SYNTHETIC',BranchID:'TEST'}],
    SAInvoiceDetails:[
      {RefDetailID:'one',SKUCode:'TEST-S',InventoryItemName:'Single',Quantity:1,UnitPrice:500000,TotalAmount:450000},
      {RefDetailID:'many',SKUCode:'TEST-M',InventoryItemName:'Multiple',Quantity:3,UnitPrice:100000,TotalAmount:270000}
    ]}});
  result=await repo.updateShippingInfo({recordKey:result.record.recordKey,expectedRevision:1,actor,operationId:'shipping',reason:'Fixture',
    shippingConfig:{goodsCod:720000,shippingFee:30000,allowPartialDelivery:true,...shipping}});
  await repo.handoverBatch({tenant,actor,operationId:'handover',items:[{recordKey:result.record.recordKey,expectedRevision:2}]});
  return {repo,key:result.record.recordKey};
}

function harness(api, deps={}) {
  const nodes=[];
  function node(tag, attrs={}) {
    let html='', children=[];
    const el={tagName:tag,events:{},style:{},classList:{add(){},remove(){}},disabled:'disabled' in attrs,
      value:attrs.value||'',hidden:'hidden' in attrs,children:[],textContent:'',
      getAttribute:k=>attrs[k],setAttribute(k,v){attrs[k]=v;},
      removeAttribute(k){delete attrs[k];},setSelectionRange(){},
      appendChild(ch){this.children.push(ch);},remove(){this.removed=true;},
      addEventListener(n,f){this.events[n]=f;},
      showModal(){this.open=true;},close(){this.open=false;this.events.close?.();},
      querySelector(sel){return this.querySelectorAll(sel)[0]||null;},
      querySelectorAll(sel){return children.filter(ch=>sel[0]==='#'?ch.getAttribute('id')===sel.slice(1):
        sel[0]==='.'?(ch.getAttribute('class')||'').split(' ').includes(sel.slice(1)):
        sel[0]==='['?ch.getAttribute('name')===sel.match(/"([^"]+)"/)[1]:ch.tagName===sel);},
      get innerHTML(){return html;},set innerHTML(value){html=value;children=[];
        for(const match of value.matchAll(/<([a-z][\w-]*)\b([^>]*)>/gi)) {
          const a={}; for(const m of match[2].matchAll(/([\w-]+)(?:="([^"]*)")?/g)) a[m[1]]=m[2]||'';
          children.push(node(match[1],a));
        }
      }};
    nodes.push(el);return el;
  }
  const document={createElement:node,body:node('body'),querySelector:()=>null,getElementById:()=>null};
  const context={document,console,Intl,Date,setTimeout:()=>0,clearTimeout(){},module:{exports:{}},
    require:name=>require('./partial-delivery/'+name.replace('./',''))};
  vm.runInNewContext(fs.readFileSync(__dirname+'/partial-delivery/ui.js','utf8'),context);
  const controller=context.module.exports.createController({api,getTenant:()=>tenant,getActor:()=>actor,...deps});
  controller.openModal('list','in_delivery');
  return {root:()=>nodes.find(n=>n.id==='pd-modal-root'),dialogs:()=>document.body.children.filter(n=>n.tagName==='dialog'&&!n.removed)};
}

test('invoice values preserve discounts and zero; missing values stay unknown',()=>{
  assert.equal(Lines.invoiceLineValue({totalAmount:450000,unitPrice:500000,sentQty:1}),450000);
  assert.equal(Lines.invoiceLineValue({totalAmount:0,invoiceValueKnown:true}),0);
  assert.equal(Lines.invoiceLineValue({totalAmount:0,invoiceValueKnown:false}),null);
  assert.equal(Lines.invoiceLineValue({totalAmount:null}),null);
  assert.equal(Lines.invoiceLineValue({totalAmount:-1}),null);
  const record=Domain.createTrackingRecord({tenant,actor,invoiceData:{
    FooterSAInvoiceDetail:[{RefID:'VALUE',BranchID:'TEST'}],
    SAInvoiceDetails:[{RefDetailID:'Z',Quantity:1,TotalAmount:0,totalAmount:99},{RefDetailID:'U',Quantity:1}]
  }}).record;
  assert.equal(Lines.invoiceLineValue(record.lines[0]),0);
  assert.equal(Lines.invoiceLineValue(record.lines[1]),null);
});

test('images require exact unique SKU; lookup omits credentials and stops on rate limit',async()=>{
  const products=[{imageUrl:'/images/test.png',variants:[{skuVariant:'TEST-M'}]}];
  assert.equal(Lines.productImage(products,'test-m'),'https://tra-cuu-misa.pages.dev/images/test.png');
  assert.equal(Lines.productImage(products,'TEST'), '');
  assert.equal(Lines.productImage([...products,...products],'TEST-M'),'');
  assert.equal(Lines.productImage([{...products[0],imageUrl:'javascript:alert(1)'}],'TEST-M'),'');
  let calls=0;
  const images=await Lines.fetchImages(['TEST-M','TEST-S','OTHER'],async(url,opts)=>{
    calls++;assert.equal(opts.credentials,'omit');assert.equal(opts.headers,undefined);
    return calls===1?{ok:true,json:async()=>({success:true,products})}:{ok:false,status:429};
  });
  assert.equal(images['TEST-M'],products[0].imageUrl.replace('/images','https://tra-cuu-misa.pages.dev/images'));
  assert.equal(calls,2);
  const recovered=await Lines.fetchImages(['BROKEN','TEST-M'],async url=>{
    if(url.includes('BROKEN')) throw Error('Synthetic offline image');
    return {ok:true,json:async()=>({success:true,products})};
  });
  assert.ok(recovered['TEST-M']);
});

test('return bounds include goods already received by shop',()=>{
  const line={lineId:'L',sentQty:3,receivedQty:1,restockedQty:0};
  for(const n of [-1,0,1.5,4,NaN]) assert.throws(()=>Lines.returnUpdate(line,n));
  assert.deepEqual(Lines.returnUpdate(line,2),{lineId:'L',acceptedQty:1,returnExpectedQty:2});
});

test('detail: single returns immediately, multiple asks quantity, COD is saved independently',async()=>{
  const {repo,key}=await fixture();let outcomeCalls=0;
  const h=harness({listRecords:()=>repo.listRecords(tenant),getPendingIntents:async()=>[],
    getRecordWithEvents:k=>repo.getRecordWithEvents(k),
    reportOutcome:async p=>{outcomeCalls++;return repo.reportOutcome(p);},updateShippingInfo:p=>repo.updateShippingInfo(p)});
  await tick();
  h.root().querySelector('.pd-open-detail-btn').events.click();await tick();
  assert.ok(h.root().innerHTML.includes('Giá trị hàng (HĐ)'));
  assert.ok(h.root().innerHTML.includes('450.000 đ'));
  assert.ok(!h.root().innerHTML.includes('<th>Khách nhận</th>'));
  assert.ok(!h.root().innerHTML.includes('Đã báo hoàn:'));
  assert.ok(!h.root().innerHTML.includes('Shop đã nhận về:'));
  const history=h.root().querySelector('#pd-history-container').innerHTML;
  assert.ok(history.includes('Thêm đơn giao SG'));
  assert.ok(history.includes('Bàn giao cho shipper'));
  assert.ok(!history.includes('[CREATE_TRACKING]'));
  assert.ok(!history.includes('(v0'));
  await h.root().querySelectorAll('.pd-return-line-btn')[0].events.click();
  assert.equal(h.dialogs().length,0);assert.equal(outcomeCalls,1);
  let record=(await repo.getRecordWithEvents(key)).record;
  assert.equal(record.lines[0].returnExpectedQty,1);
  assert.equal(record.lines[1].returnExpectedQty,0);
  assert.equal(record.shippingConfig.totalCod,750000);
  await h.root().querySelectorAll('.pd-return-line-btn')[1].events.click();
  const dialog=h.dialogs()[0];assert.ok(dialog.open);assert.equal(outcomeCalls,1);
  dialog.querySelector('[name="quantity"]').value='2';
  await dialog.querySelector('form').events.submit({preventDefault(){}});
  assert.equal(h.dialogs().length,0);assert.equal(outcomeCalls,2);
  record=(await repo.getRecordWithEvents(key)).record;
  assert.equal(record.lines[1].returnExpectedQty,2);assert.equal(record.lines[1].acceptedQty,1);
  assert.ok(record.lines.every(l=>l.receivedQty===0&&l.restockedQty===0));
  assert.equal(record.shippingConfig.totalCod,750000);
  let input=h.root().querySelector('#pd-inline-cod-input');input.value='200.000';
  await h.root().querySelector('#pd-save-inline-cod').events.click();
  const after=await repo.getRecordWithEvents(key);
  assert.equal(after.record.shippingConfig.totalCod,200000);
  assert.equal(after.record.shippingConfig.shippingFee,30000);
  assert.equal(after.record.shippingConfig.goodsCod,170000);
  assert.deepEqual(after.record.lines,record.lines);
  assert.equal(after.events.filter(e=>e.type===Domain.EVENT_TYPES.REPORT_OUTCOME).length,2);
  assert.equal(after.events.at(-1).type,Domain.EVENT_TYPES.UPDATE_SHIPPING_INFO);
  input=h.root().querySelector('#pd-inline-cod-input');input.value='10.000';
  await h.root().querySelector('#pd-save-inline-cod').events.click();
  assert.ok(h.root().querySelector('#pd-inline-cod-feedback').textContent.includes('nhỏ hơn phí ship'));
  assert.equal((await repo.getRecordWithEvents(key)).record.shippingConfig.totalCod,200000);
});

test('shipping can be edited inline, recalculates included COD and preserves drafts through return',async()=>{
  const {repo,key}=await fixture({allowPartialDelivery:false});
  const h=harness({listRecords:()=>repo.listRecords(tenant),getPendingIntents:async()=>[],
    getRecordWithEvents:k=>repo.getRecordWithEvents(k),reportOutcome:p=>repo.reportOutcome(p),updateShippingInfo:p=>repo.updateShippingInfo(p)});
  await tick();h.root().querySelector('.pd-open-detail-btn').events.click();await tick();
  assert.ok(h.root().innerHTML.includes('Lý do khách trả hàng'));
  const ship=h.root().querySelector('#pd-inline-ship-input');
  ship.value='';ship.events.input();
  assert.equal(h.root().querySelector('#pd-inline-cod-input').value,'750.000');
  ship.value='40.000';ship.events.input();
  assert.equal(h.root().querySelector('#pd-inline-cod-input').value,'760.000');
  assert.equal((await repo.getRecordWithEvents(key)).record.shippingConfig.shippingFee,30000);
  h.root().querySelector('#pd-outcome-exception-reason').value='Khách không vừa size';
  await h.root().querySelector('.pd-return-line-btn').events.click();
  assert.equal(h.root().querySelector('#pd-inline-ship-input').value,'40.000');
  assert.equal(h.root().querySelector('#pd-inline-cod-input').value,'760.000');
  await h.root().querySelector('#pd-save-inline-cod').events.click();
  const after=(await repo.getRecordWithEvents(key)).record;
  assert.equal(after.shippingConfig.shippingFee,40000);
  assert.equal(after.shippingConfig.goodsCod,720000);
  assert.equal(after.shippingConfig.totalCod,760000);
});

test('separate/sender-paid shipping changes do not increase COD',async()=>{
  for(const mode of [{payer:'sender_shop'},{payer:'recipient',collectionMode:'collect_separately'}]) {
    const {repo,key}=await fixture({...mode,preserveHistoricalFeeMode:true});
    const h=harness({listRecords:()=>repo.listRecords(tenant),getPendingIntents:async()=>[],
      getRecordWithEvents:k=>repo.getRecordWithEvents(k),updateShippingInfo:p=>repo.updateShippingInfo(p)});
    await tick();h.root().querySelector('.pd-open-detail-btn').events.click();await tick();
    const ship=h.root().querySelector('#pd-inline-ship-input');ship.value='50.000';ship.events.input();
    assert.equal(h.root().querySelector('#pd-inline-cod-input').value,'720.000');
    await h.root().querySelector('#pd-save-inline-cod').events.click();
    const after=(await repo.getRecordWithEvents(key)).record.shippingConfig;
    assert.equal(after.totalCod,720000);assert.equal(after.shippingFee,50000);
    assert.equal(after.payer,mode.payer);
    if(mode.collectionMode) assert.equal(after.collectionMode,mode.collectionMode);
  }
});

test('invoice number opens existing product viewer with exact RefID and blocks duplicate clicks',async()=>{
  const {repo}=await fixture();let calls=0, shown=0, release;
  const gate=new Promise(resolve=>release=resolve);
  const data={FooterSAInvoiceDetail:[{RefID:'RET'}],SAInvoiceDetails:[]};
  const h=harness({listRecords:()=>repo.listRecords(tenant),getPendingIntents:async()=>[]},{
    onGetInvoiceDetail:async p=>{calls++;assert.equal(p.refId,'RET');assert.deepEqual(p.tenant,tenant);await gate;return {data};},
    onShowInvoiceDetail:p=>{shown++;assert.equal(p.data,data);assert.equal(p.context,'giao_sg_invoice_lookup');}
  });
  await tick();const button=h.root().querySelector('.pd-view-invoice-btn');assert.ok(button);
  const pending=button.events.click();await button.events.click();assert.equal(calls,1);assert.ok(button.disabled);
  release();await pending;assert.equal(shown,1);assert.equal(button.disabled,false);
});

test('failed product lookup does not open viewer and allows retry',async()=>{
  const {repo}=await fixture();let calls=0, shown=0;
  const h=harness({listRecords:()=>repo.listRecords(tenant),getPendingIntents:async()=>[]},{
    onGetInvoiceDetail:async()=>{calls++;throw Error('Synthetic read failure');},onShowInvoiceDetail:()=>shown++
  });
  await tick();const button=h.root().querySelector('.pd-view-invoice-btn');
  await button.events.click();await button.events.click();assert.equal(calls,2);assert.equal(shown,0);assert.equal(button.disabled,false);
});

test('batch return checkboxes receive only selected outstanding balance and prevent duplicate submission',async()=>{
  const {repo,key}=await fixture();
  let record=(await repo.getRecordWithEvents(key)).record;
  await repo.reportOutcome({recordKey:key,expectedRevision:record.revision,actor,operationId:'returns',
    updates:record.lines.map(line=>Lines.returnUpdate(line,line.sentQty))});
  record=(await repo.getRecordWithEvents(key)).record;
  await repo.receiveReturnBatch({actor,operationId:'earlier-receipt',items:[{recordKey:key,expectedRevision:record.revision,
    lineUpdates:[{lineId:record.lines[1].lineId,deltaReceivedQty:1}]}]});
  let calls=0, release;const gate=new Promise(resolve=>release=resolve);
  const h=harness({listRecords:()=>repo.listRecords(tenant),getPendingIntents:async()=>[],receiveReturnBatch:async p=>{
    calls++;await gate;return repo.receiveReturnBatch(p);
  }});
  await tick();h.root().querySelector('#pd-nav-batch').events.click();
  assert.ok(!h.root().innerHTML.includes('pd-batch-qty'));
  const submit=h.root().querySelector('#pd-batch-submit-btn');
  await submit.events.click();assert.equal(calls,0);
  const checks=h.root().querySelectorAll('.pd-batch-check');assert.equal(checks.length,2);
  checks[1].checked=true;
  const pending=submit.events.click();await submit.events.click();assert.equal(calls,1);
  release();await pending;
  record=(await repo.getRecordWithEvents(key)).record;
  assert.equal(record.lines[0].receivedQty,0);
  assert.equal(record.lines[1].receivedQty,3);
  assert.equal(h.root().querySelectorAll('.pd-batch-check').length,1);
});

test('batch receipt retry reuses original quantities and operation ID after uncertain response',async()=>{
  const {repo,key}=await fixture();let record=(await repo.getRecordWithEvents(key)).record;
  await repo.reportOutcome({recordKey:key,expectedRevision:record.revision,actor,operationId:'returns',
    updates:record.lines.map(line=>Lines.returnUpdate(line,line.sentQty))});
  const requests=[];
  const h=harness({listRecords:()=>repo.listRecords(tenant),getPendingIntents:async()=>[],receiveReturnBatch:async p=>{
    requests.push(p);const result=await repo.receiveReturnBatch(p);
    if(requests.length===1) throw Error('Synthetic lost response after commit');
    return result;
  }});
  await tick();h.root().querySelector('#pd-nav-batch').events.click();
  h.root().querySelectorAll('.pd-batch-check')[1].checked=true;
  const submit=h.root().querySelector('#pd-batch-submit-btn');
  await submit.events.click();await submit.events.click();
  assert.equal(requests.length,2);assert.equal(requests[0].operationId,requests[1].operationId);
  assert.deepEqual(requests[0].items,requests[1].items);
  record=(await repo.getRecordWithEvents(key)).record;
  assert.equal(record.lines[0].receivedQty,0);assert.equal(record.lines[1].receivedQty,3);
});
