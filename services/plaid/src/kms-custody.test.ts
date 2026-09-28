import {randomBytes,randomUUID,createCipheriv,createDecipheriv} from 'node:crypto';
import {it,expect,describe,vi} from 'vitest';
import {createKmsCustody,type KmsBinding,type KmsPort} from './kms-custody.js';

/* Fake KMS with the real contract that matters: the wrapped key only unwraps under the
 * identical key ID and encryption context. This is a test double, not KMS evidence. */
function fakeKms(){const master=randomBytes(32);let calls=0;
 const ctx=(c:Readonly<Record<string,string>>)=>Buffer.from(JSON.stringify(Object.keys(c).sort().map(k=>[k,c[k]])));
 const port:KmsPort&{calls:()=>number;fail?:boolean}={
  async generateDataKey({keyId,encryptionContext}){calls++;const pt=randomBytes(32),n=randomBytes(12),c=createCipheriv('aes-256-gcm',master,n);c.setAAD(Buffer.concat([Buffer.from(keyId),ctx(encryptionContext)]));
   return{plaintext:Uint8Array.from(pt),ciphertext:Buffer.concat([n,c.update(pt),c.final(),c.getAuthTag()]),keyId};},
  async decrypt({keyId,ciphertext,encryptionContext}){calls++;if(port.fail)throw new Error('AccessDenied: arn:aws:kms:private-detail');const b=Buffer.from(ciphertext),d=createDecipheriv('aes-256-gcm',master,b.subarray(0,12));
   d.setAAD(Buffer.concat([Buffer.from(keyId),ctx(encryptionContext)]));d.setAuthTag(b.subarray(-16));return{plaintext:Uint8Array.from(Buffer.concat([d.update(b.subarray(12,-16)),d.final()])),keyId};},
  calls:()=>calls};
 return port;}
const binding=():KmsBinding=>({environment:'sandbox',householdId:randomUUID(),incarnationId:randomUUID(),itemId:randomUUID(),providerItemId:'item-'+randomUUID().replace(/-/g,''),revision:1});
const token=()=>'access-sandbox-'+randomUUID();
const KEY='alias/pellum-financial-custody-test';

describe('KMS-shaped financial custody seam',()=>{
 it('seals with a fresh KMS data key bound to the full Item context and opens only inside the operation',async()=>{
  const kms=fakeKms(),c=createKmsCustody(kms,KEY),b=binding(),t=token(),e=await c.seal(b,t);
  expect(JSON.stringify(e)).not.toContain(t);expect(e).toMatchObject({version:2,keyId:KEY});
  expect(await c.useAsync(b,e,async v=>{expect(v).toBe(t);return 'ok';})).toBe('ok');
 });
 it.each(['householdId','incarnationId','itemId','providerItemId','revision','environment'] as const)('a wrapped key transplanted across %s cannot be unwrapped',async field=>{
  const kms=fakeKms(),c=createKmsCustody(kms,KEY),b=binding(),e=await c.seal(b,token());
  const moved={...b,[field]:field==='revision'?2:field==='environment'?'local-synthetic-sandbox':field==='providerItemId'?'item-other':randomUUID()};
  let called=false;await expect(c.useAsync(moved as KmsBinding,e,async()=>{called=true;})).rejects.toThrow('Financial custody refused');expect(called).toBe(false);
 });
 it('refuses a different key ID, corrupted envelopes, echoed tokens and non-token plaintext',async()=>{
  const kms=fakeKms(),c=createKmsCustody(kms,KEY),b=binding(),t=token(),e=await c.seal(b,t);
  await expect(createKmsCustody(kms,'alias/other').useAsync(b,e,async()=>1)).rejects.toThrow();
  for(const k of ['wrappedKey','nonce','ciphertext'] as const){const bad={...e,[k]:e[k].slice(0,-2)+(e[k].endsWith('A')?'BA':'AA')};await expect(c.useAsync(b,bad,async()=>1)).rejects.toThrow();}
  await expect(c.useAsync(b,e,async v=>({v}))).rejects.toThrow();
  await expect(c.seal(b,'not-a-token')).rejects.toThrow();
 });
 it('never leaks provider error text and makes exactly one bounded attempt',async()=>{
  const kms=fakeKms(),c=createKmsCustody(kms,KEY),b=binding(),e=await c.seal(b,token());kms.fail=true;const before=kms.calls();
  const failure=await c.useAsync(b,e,async()=>1).catch(x=>x as Error);expect(String(failure)).not.toMatch(/arn|AccessDenied/);expect(kms.calls()-before).toBe(1);
  const slow=createKmsCustody({generateDataKey:()=>new Promise(()=>undefined),decrypt:()=>new Promise(()=>undefined)},KEY,100);
  await expect(slow.seal(b,token())).rejects.toThrow('Financial custody refused');
 });
 it('rotation re-seals to exactly the next revision with a fresh data key',async()=>{
  const kms=fakeKms(),c=createKmsCustody(kms,KEY),b=binding(),t=token(),e=await c.seal(b,t);
  await expect(c.rewrap(b,e,3)).rejects.toThrow();
  const next=await c.rewrap(b,e,2);expect(next.wrappedKey).not.toBe(e.wrappedKey);
  expect(await c.useAsync({...b,revision:2},next,async v=>v===t)).toBe(true);
  await expect(c.useAsync(b,next,async()=>1)).rejects.toThrow();
 });
});


it.each(['seal','open'] as const)('custody aborts a timed-out %s and disposes late plaintext from a cancellation-ignoring port',async operation=>{
 const kms=fakeKms(),b=binding(),t=token(),e=await createKmsCustody(kms,KEY).seal(b,t);
 let signal:AbortSignal|undefined,finish!:()=>void,called=false;
 const late=new Uint8Array(32).fill(7);
 const delayed=(options?:{signal?:AbortSignal})=>{signal=options?.signal;return new Promise<{plaintext:Uint8Array;ciphertext:Uint8Array;keyId:string}>(resolve=>{
  finish=()=>resolve({plaintext:late,ciphertext:new Uint8Array(32),keyId:KEY});
 });};
 const port:KmsPort={generateDataKey:(input,options)=>operation==='seal'?delayed(options):kms.generateDataKey(input,options),
  decrypt:(_input,options)=>delayed(options)};
 vi.useFakeTimers();
 try{
  const custody=createKmsCustody(port,KEY,100);
  const pending=operation==='seal'?custody.seal(b,t):custody.useAsync(b,e,async()=>{called=true;return 'safe';});
  const refused=expect(pending).rejects.toThrow(/^Financial custody refused$/);
  await vi.advanceTimersByTimeAsync(100);await refused;expect(signal?.aborted).toBe(true);expect(called).toBe(false);
  finish();await vi.advanceTimersByTimeAsync(0);expect([...late].every(v=>v===0)).toBe(true);
 }finally{vi.useRealTimers();}
});

it.each(['short-key','oversized-key','wrong-key-id','missing-ciphertext','oversized-ciphertext'] as const)(
 'seal validates %s before copying the data key and zeroes available plaintext',async kind=>{
 const plaintext=new Uint8Array(kind==='short-key'?31:kind==='oversized-key'?1024*1024:32).fill(7);
 const result={plaintext,keyId:kind==='wrong-key-id'?'alias/other':KEY,
  ciphertext:kind==='missing-ciphertext'?undefined:new Uint8Array(kind==='oversized-ciphertext'?1025:32)};
 const port:KmsPort={generateDataKey:async()=>result as Awaited<ReturnType<KmsPort['generateDataKey']>>,
  decrypt:async()=>{throw new Error('unused');}};
 const copy=vi.spyOn(Buffer,'from');
 try{
  await expect(createKmsCustody(port,KEY).seal(binding(),token())).rejects.toThrow(/^Financial custody refused$/);
  expect(copy.mock.calls.some(args=>(args[0] as unknown)===plaintext)).toBe(false);
  expect(plaintext.every(v=>v===0)).toBe(true);
 }finally{copy.mockRestore();}
});

it.each(['short-key','oversized-key','wrong-key-id'] as const)(
 'open validates %s before copying the data key and zeroes available plaintext',async kind=>{
 const kms=fakeKms(),b=binding(),e=await createKmsCustody(kms,KEY).seal(b,token());
 const plaintext=new Uint8Array(kind==='short-key'?31:kind==='oversized-key'?1024*1024:32).fill(7);
 const port:KmsPort={generateDataKey:kms.generateDataKey,decrypt:async()=>({plaintext,keyId:kind==='wrong-key-id'?'alias/other':KEY})};
 const copy=vi.spyOn(Buffer,'from');let called=false;
 try{
  await expect(createKmsCustody(port,KEY).useAsync(b,e,async()=>{called=true;})).rejects.toThrow(/^Financial custody refused$/);
  expect(copy.mock.calls.some(args=>(args[0] as unknown)===plaintext)).toBe(false);
  expect(plaintext.every(v=>v===0)).toBe(true);expect(called).toBe(false);
 }finally{copy.mockRestore();}
 });

it('zeroes owned unauthenticated GCM output and the unwrapped key when the tag is invalid',async()=>{
 const kms=fakeKms(),b=binding(),t=token(),envelope=await createKmsCustody(kms,KEY).seal(b,t);
 const sealed=Buffer.from(envelope.ciphertext,'base64url'),last=sealed.length-1;
 sealed[last]=sealed[last]!^1; // Alter only the tag: update still yields the original token bytes.
 const tampered={...envelope,ciphertext:sealed.toString('base64url')};
 let unwrapped:Uint8Array|undefined,called=false;
 const port:KmsPort={generateDataKey:kms.generateDataKey,async decrypt(input,options){
  const result=await kms.decrypt(input,options);unwrapped=result.plaintext;return result;
 }};
 const tokenBytes=Buffer.from(t),ownedDecoded:Buffer[]=[];
 // Observe real crypto output without replacing encryption/decryption or final().
 // The public zero-key probe obtains the same native decipher prototype and is
 // immediately destroyed; it never holds a provider token or operational key.
 const probe=createDecipheriv('aes-256-gcm',Buffer.alloc(32),Buffer.alloc(12));
 const prototype=Object.getPrototypeOf(probe) as ReturnType<typeof createDecipheriv>;
 probe.destroy();
 const originalUpdate=prototype.update,update=vi.spyOn(prototype,'update');
 update.mockImplementation(function(this:ReturnType<typeof createDecipheriv>,...args:unknown[]){
  const result=Reflect.apply(originalUpdate,this,args) as Buffer|string;
  if(Buffer.isBuffer(result)&&result.equals(tokenBytes))ownedDecoded.push(result);
  return result;
 } as typeof originalUpdate);
 try{
  await expect(createKmsCustody(port,KEY).useAsync(b,tampered,async()=>{called=true;return 'safe';})).rejects.toThrow(/^Financial custody refused$/);
  expect(ownedDecoded).toHaveLength(1);
  expect(ownedDecoded[0]!.every(value=>value===0)).toBe(true);
  expect(unwrapped).toBeInstanceOf(Uint8Array);
  expect(unwrapped!.every(value=>value===0)).toBe(true);expect(called).toBe(false);
 }finally{update.mockRestore();tokenBytes.fill(0);}
});
