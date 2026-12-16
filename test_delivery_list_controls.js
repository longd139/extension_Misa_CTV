const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const UI = require('./partial-delivery/ui.js');
const Domain = require('./partial-delivery/domain.js');
const Store = require('./partial-delivery/store.js');
const Launcher = require('./content/delivery-launcher.js');
const tenant = { companyCode: 'cobedenim', branchId: 'BR1' };
const actor = { name: 'Synthetic tester', userId: 'U1', source: 'manual_input' };
function invoice(id) {
  return { FooterSAInvoiceDetail: [{ RefID: id, RefNo: 'HD-'+id, RefDate: '2026-12-16T08:00:00', BranchID: 'BR1', CustomerName: 'Test' }],
    SAInvoiceDetails: [{ RefDetailID: id+'-L', SKUCode: 'TEST-L', InventoryItemName: 'Test', Quantity: 2, UnitPrice: 100, TotalAmount: 200 }] };
}
function handed() {
  const record = Domain.createTrackingRecord({ invoiceData: invoice('A'), tenant, actor, now: '2026-12-16T01:00:00Z' }).record;
  return Domain.handoverRecordToShipper({ record, batchId: 'batch', handedOverAt: '2026-12-16T02:00:00Z', actor }).record;
}
test('newest tracking records stay at the bottom regardless of edits and invoice dates', () => {
  const records = [
    { recordKey: 'new', createdAt: '2026-12-16T10:00:00Z', refDate: '2026-01-01' },
    { recordKey: 'old', createdAt: '2026-12-15T10:00:00Z', updatedAt: '2026-12-18T10:00:00Z' },
    { recordKey: 'middle', createdAt: '2026-12-16T15:00:00+07:00' }
  ];
  assert.deepEqual(UI.sortRecordsOldestFirst(records).map(r=>r.recordKey), ['old','middle','new']);
  assert.equal(records[0].recordKey,'new');
  assert.deepEqual(UI.sortRecordsOldestFirst([{recordKey:'b'}, {recordKey:'a'}]).map(r=>r.recordKey),['a','b']);
});
test('quick receipt is available only for eligible dispatched orders', () => {
  const r = handed(); assert.equal(UI.canQuickAccept(r), true);
  assert.equal(UI.canQuickAccept({ ...r, handoverStatus: Domain.HANDOVER_STATUS.WAITING, handedOverAt:null, handoverBatchId:null }), false);
  assert.equal(UI.canQuickAccept({ ...r, misaStatus: Domain.MISA_STATUS.CANCELLED }), false);
  assert.equal(UI.canQuickAccept({ ...r, misaStatus: Domain.MISA_STATUS.CANCEL_PENDING_VERIFICATION }), false);
  assert.equal(UI.canQuickAccept({ ...r, lines: r.lines.map(l=>({...l, receivedQty:1})) }), false);
  assert.equal(UI.canQuickAccept({ ...r, lines: r.lines.map(l=>({...l, restockedQty:1})) }), false);
  const accepted = Domain.markAllAccepted({ record:r, actor }).record;
  assert.equal(UI.canQuickAccept(accepted),false);
});
test('header launcher mounts beside saved invoices, moves after rerender and does not duplicate', () => {
  let click, creates=0, opens=0, button;
  const badge = { style:{}, textContent:'' };
  function anchor() { return { textContent:'HĐ lưu tạm', children:[], getClientRects:()=>[1], closest:()=>null,
    parentElement:{classList:{add(){}}}, nextElementSibling:null, insertAdjacentElement(where, el) { assert.equal(where,'afterend'); this.nextElementSibling=el; button=el; } }; }
  let current = anchor();
  const doc = { querySelectorAll: selector => selector.startsWith('button') ? [current] : [], getElementById:()=>button,
    createElement() { creates++; return { tagName:'BUTTON', setAttribute(){}, querySelector:()=>badge,
      addEventListener(type, handler) { click=handler; } }; } };
  assert.equal(Launcher.mount(doc,()=>opens++,3),true);
  assert.equal(button.className.includes('pd-topbar-launcher'),true); assert.equal(badge.textContent,'3');
  Launcher.mount(doc,()=>opens++,0); assert.equal(creates,1); assert.equal(badge.style.display,'none');
  current=anchor(); Launcher.mount(doc,()=>opens++,4); assert.equal(current.nextElementSibling,button); assert.equal(creates,1);
  click({preventDefault(){},stopPropagation(){}}); assert.equal(opens,1);
  assert.equal(Launcher.findAnchor({...doc,querySelectorAll:()=>[]}),null);
});
test('POS launcher sits outside the fixed-width saved-invoice wrapper', () => {
  const classes=[]; const toolbar={classList:{add:name=>classes.push(name)}};
  let inserted;
  const slot={parentElement:toolbar,insertAdjacentElement(position,node){inserted=node;this.nextElementSibling=node;}};
  const wrapper={parentElement:slot};
  const anchor={textContent:'HĐ lưu tạm',parentElement:wrapper,getClientRects:()=>[1],
    closest:selector=>selector==='.misa-toolbar-left'?toolbar:null,
    insertAdjacentElement(){throw Error('Must not put launcher inside the 120px wrapper');}};
  const badge={style:{}};
  const doc={querySelectorAll:()=>[anchor],getElementById:()=>null,
    createElement:()=>({tagName:'BUTTON',setAttribute(){},addEventListener(){},querySelector:()=>badge})};
  Launcher.mount(doc,()=>{},0);
  assert.equal(inserted.id,'pd-menu-item-partial');
  assert.deepEqual(classes,['pd-has-delivery-launcher']);
});

function uiContext(api) {
  const nodes=[];
  function makeNode(tag) {
    let html='', buttons=[];
    const node={ tagName:tag,style:{},children:[],events:{},classList:{add(){},remove(){}},
      appendChild(child){this.children.push(child);child.parentNode=this;},addEventListener(name,fn){this.events[name]=fn;},remove(){},
      querySelector(){return null;},querySelectorAll(selector){return selector==='.pd-quick-accept-btn'?buttons:[];},
      get innerHTML(){return html;},set innerHTML(value){html=value;buttons=[];
        for(const match of html.matchAll(/<button[^>]*class="[^"]*pd-quick-accept-btn[^"]*"[^>]*data-key="([^"]+)"[^>]*>/g)){
          const events={};buttons.push({disabled:false,textContent:'Đã nhận',getAttribute:()=>match[1],addEventListener(n,f){events[n]=f;},events});
        }
      }}; nodes.push(node); return node;
  }
  const document={createElement:makeNode,body:makeNode('BODY'),querySelector:()=>null,getElementById:()=>null};
  const context={document,console,Intl,Date,setTimeout:()=>0,clearTimeout(){},module:{exports:{}},
    require: name=>require('./partial-delivery/'+name.replace('./',''))};
  vm.runInNewContext(fs.readFileSync(require('node:path').join(__dirname,'partial-delivery/ui.js'),'utf8'),context);
  const controller=context.module.exports.createController({api,getTenant:()=>tenant,getActor:()=>actor});
  controller.openModal('list','in_delivery');
  return { root:()=>nodes.find(n=>n.id==='pd-modal-root'), controller };
}
test('one-click receipt uses repository revision/audit and prevents duplicate clicks',async()=>{
  const repo=Store.createRepository(Store.createMemoryStorageEngine());
  const initial=await repo.createTracking({invoiceData:invoice('Q'),tenant,actor,operationId:'create'});
  await repo.handoverBatch({items:[{recordKey:initial.record.recordKey,expectedRevision:1}],actor,tenant,operationId:'handover'});
  let calls=0, release;const gate=new Promise(resolve=>release=resolve);
  const h=uiContext({listRecords:()=>repo.listRecords(tenant),getPendingIntents:async()=>[],
    markAllAccepted:async payload=>{calls++;await gate;return repo.markAllAccepted(payload);}});
  await new Promise(resolve=>setImmediate(resolve));
  assert.ok(h.root().innerHTML.includes('popover="auto"'));
  const button=h.root().querySelectorAll('.pd-quick-accept-btn')[0]; assert.ok(button);
  const first=button.events.click(); await button.events.click(); assert.equal(calls,1); assert.equal(button.disabled,true);
  release(); await first;
  const result=await repo.getRecordWithEvents(initial.record.recordKey);
  assert.equal(result.record.lines[0].acceptedQty,2); assert.equal(result.record.lines[0].receivedQty,0);
  assert.equal(result.record.lines[0].restockedQty,0);
  assert.equal(result.events.filter(e=>e.type===Domain.EVENT_TYPES.MARK_ALL_ACCEPTED).length,1);
  assert.equal(h.root().querySelectorAll('.pd-quick-accept-btn').length,0);
});
test('failed receipt does not claim success and allows retry',async()=>{
  const record=handed();let calls=0;
  const h=uiContext({listRecords:async()=>[record],getPendingIntents:async()=>[],
    markAllAccepted:async()=>{calls++;throw Error('Synthetic revision conflict');}});
  await new Promise(resolve=>setImmediate(resolve));
  await h.root().querySelectorAll('.pd-quick-accept-btn')[0].events.click();
  assert.equal(calls,1);assert.equal(record.lines[0].acceptedQty,0);
  assert.equal(h.root().querySelectorAll('.pd-quick-accept-btn')[0].disabled,false);
});
