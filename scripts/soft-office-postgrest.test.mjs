import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';

const origin = process.env.SOFT_TEST_ORIGIN;
const secret = process.env.SOFT_TEST_JWT_SECRET;
assert.match(origin ?? '', /^http:\/\/127\.0\.0\.1:[0-9]+$/, 'use the disposable local runner');
assert.match(secret ?? '', /^[a-f0-9]{64}$/, 'use an ephemeral local signing secret');

const fixture = [1,2,3].map(n => ({
  user: '00000000-0000-4000-8000-00000000000'+n,
  office: '10000000-0000-4000-8000-00000000000'+n,
}));
const [a,b,c] = fixture;
const compact = input => Buffer.from(JSON.stringify(input)).toString('base64url');
function bearer(account) {
  const data = compact({alg:'HS256',typ:'JWT'}) + '.' +
    compact({role:'authenticated',sub:account.user,exp:Math.floor(Date.now()/1000)+180});
  return 'Bearer '+data+'.'+createHmac('sha256',secret).update(data).digest('base64url');
}
async function request(account, table, filter={}, {method='GET', value}={}) {
  const url = new URL('/'+table,origin);
  url.search = new URLSearchParams(filter).toString();
  const headers = {Accept:'application/json'};
  if (account) headers.Authorization = bearer(account);
  if (value) Object.assign(headers, {'Content-Type':'application/json',Prefer:'return=representation'});
  const response = await fetch(url,{method,headers,body:value?JSON.stringify(value):undefined,signal:AbortSignal.timeout(3000)});
  return {status:response.status,body:await response.json()};
}
const bookings = (account,office) => request(account,'soft_demo_bookings',{
  reference:'eq.DEMO-001',...(office?{office_id:'eq.'+office}:{})
});
const memberships = account => request(account,'soft_demo_memberships');
const patch = (account,office,value) => request(account,'soft_demo_bookings',{
  office_id:'eq.'+office,reference:'eq.DEMO-001'
},{method:'PATCH',value});
const row = (office,headcount,return_due) => ({office_id:office,reference:'DEMO-001',headcount,return_due});
const ok = body => ({status:200,body});
const show = (rows,today) => ({
  overdue:rows.filter(r=>r.return_due<today).reduce((sum,r)=>sum+r.headcount,0),
  today:rows.filter(r=>r.return_due===today).reduce((sum,r)=>sum+r.headcount,0),
  export:{fictional:true,bookings:rows},
});

test('same booking reference resolves only to the caller’s office', async () => {
  const aa = row(a.office,4,'2026-12-12'), bb = row(b.office,3,'2026-12-13');
  assert.deepEqual(await bookings(a),ok([aa]));
  assert.deepEqual(await bookings(b),ok([bb]));
  assert.deepEqual(show((await bookings(a)).body,'2026-12-13'),{overdue:4,today:0,export:{fictional:true,bookings:[aa]}});
  assert.deepEqual(show((await bookings(b)).body,'2026-12-13'),{overdue:0,today:3,export:{fictional:true,bookings:[bb]}});
  assert.deepEqual(await bookings(a,b.office),ok([]));
  assert.deepEqual(await bookings(b,a.office),ok([]));
});
test('no membership means no rows; anonymous has no table grants', async () => {
  assert.deepEqual(await bookings(c),ok([]));
  assert.deepEqual(await memberships(c),ok([]));
  for (const result of [await bookings(),await memberships()]) {
    assert.equal(result.status,401);
    assert.equal(result.body.code,'42501');
  }
  assert.deepEqual(await memberships(a),ok([{user_id:a.user,office_id:a.office}]));
  assert.deepEqual(await memberships(b),ok([{user_id:b.user,office_id:b.office}]));
});
test('only the owning office can edit headcount; other fields and membership cannot be changed', async () => {
  const aa = row(a.office,6,'2026-12-12'), bb = row(b.office,3,'2026-12-13');
  assert.deepEqual(await patch(a,a.office,{headcount:6}),ok([aa]));
  for (const [actor,target] of [[a,b],[b,a],[c,a]]) {
    assert.deepEqual(await patch(actor,target.office,{headcount:9}),ok([]));
  }
  for (const value of [{office_id:b.office},{reference:'DEMO-002'},{return_due:'2026-12-14'}]) {
    const result = await patch(a,a.office,value);
    assert.equal(result.status,403);
    assert.equal(result.body.code,'42501');
  }
  const assign = await request(a,'soft_demo_memberships',{},{method:'POST',value:{user_id:a.user,office_id:b.office}});
  assert.equal(assign.status,403);
  assert.equal(assign.body.code,'42501');
  for (const headcount of [0,100]) {
    const result = await patch(a,a.office,{headcount});
    assert.equal(result.status,400);
    assert.equal(result.body.code,'23514');
  }
  assert.deepEqual(await bookings(a),ok([aa]));
  assert.deepEqual(await bookings(b),ok([bb]));
  assert.deepEqual(show((await bookings(a)).body,'2026-12-13'),{overdue:6,today:0,export:{fictional:true,bookings:[aa]}});
});
