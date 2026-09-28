import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';

/* Production-shaped custody seam for ADR-022 (NOT evidence of any KMS). Data keys come
 * from an injected key-management port (for example AWS KMS GenerateDataKey/Decrypt);
 * the complete Item binding is the port's encryption context, so a wrapped key copied to
 * another household/Item/revision cannot be unwrapped by the service. The plaintext data
 * key exists only for one seal/open and is zeroed. The port is the only I/O; it is
 * injected, never constructed from environment, and its errors never escape.
 * The reviewed v2 persistent envelope is unchanged by the cancellation contract. */
export interface KmsBinding {environment:'local-synthetic-sandbox'|'sandbox';householdId:string;incarnationId:string;itemId:string;providerItemId:string;revision:number}
export interface KmsCallOptions {signal?:AbortSignal}
export interface KmsPort {
 generateDataKey(input:{keyId:string;encryptionContext:Readonly<Record<string,string>>},options?:KmsCallOptions):Promise<{plaintext:Uint8Array;ciphertext:Uint8Array;keyId:string}>;
 decrypt(input:{keyId:string;ciphertext:Uint8Array;encryptionContext:Readonly<Record<string,string>>},options?:KmsCallOptions):Promise<{plaintext:Uint8Array;keyId:string}>;
}
export interface KmsEnvelope {version:2;keyId:string;wrappedKey:string;nonce:string;ciphertext:string}
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const keyIdGrammar=/^[A-Za-z0-9:/_.-]{1,256}$/;
function refuse():never{throw new Error('Financial custody refused');}
function context(b:KmsBinding):Readonly<Record<string,string>>{
 const keys=['environment','householdId','incarnationId','itemId','providerItemId','revision'];
 if(!b||typeof b!=='object'||Object.keys(b).sort().join()!==[...keys].sort().join()||!['local-synthetic-sandbox','sandbox'].includes(b.environment)
  ||![b.householdId,b.incarnationId,b.itemId].every(v=>uuid.test(v))||typeof b.providerItemId!=='string'||!/^[A-Za-z0-9_-]{1,256}$/.test(b.providerItemId)
  ||!Number.isSafeInteger(b.revision)||b.revision<1)refuse();
 return Object.freeze({purpose:'pellum-financial-custody',version:'2',environment:b.environment,household:b.householdId,incarnation:b.incarnationId,item:b.itemId,providerItem:b.providerItemId,revision:String(b.revision)});
}
const aad=(c:Readonly<Record<string,string>>)=>Buffer.from(JSON.stringify(Object.keys(c).sort().map(k=>[k,c[k]])));
const b64=(v:Uint8Array)=>Buffer.from(v).toString('base64url');
function bytes(text:unknown,min:number,max:number){if(typeof text!=='string'||!/^[A-Za-z0-9_-]+$/.test(text))refuse();const b=Buffer.from(text,'base64url');if(b.length<min||b.length>max||b.toString('base64url')!==text)refuse();return b;}
const TOKEN=/^access-(sandbox|development)-[A-Za-z0-9_-]{8,200}$/;

export function createKmsCustody(port:KmsPort,keyId:string,deadlineMs=5000){
 if(!keyIdGrammar.test(keyId)||!Number.isSafeInteger(deadlineMs)||deadlineMs<100||deadlineMs>10_000)refuse();
 // Single attempt, bounded: an ambiguous KMS call is refused, never retried here.
 const bounded=<T extends {plaintext:Uint8Array}>(call:(signal:AbortSignal)=>Promise<T>)=>new Promise<T>((resolve,reject)=>{
  const controller=new AbortController();let settled=false;
  const stop=()=>{if(settled)return;settled=true;controller.abort();reject(new Error('Financial custody refused'));};
  const timer=setTimeout(stop,deadlineMs);
  // A port that ignores cancellation still has its late plaintext bytes disposed.
  Promise.resolve().then(()=>call(controller.signal)).then(value=>{
   clearTimeout(timer);if(settled){if(value?.plaintext instanceof Uint8Array)value.plaintext.fill(0);return;}
   settled=true;resolve(value);
  },()=>{clearTimeout(timer);stop();});
 });
 async function seal(binding:KmsBinding,token:string):Promise<Readonly<KmsEnvelope>>{
  const ctx=context(binding);if(typeof token!=='string'||!TOKEN.test(token))refuse();
  const key=await bounded(signal=>port.generateDataKey({keyId,encryptionContext:ctx},{signal}));
  let dataKey:Buffer|undefined,plain:Buffer|undefined;
  try{
   if(!key||!(key.plaintext instanceof Uint8Array)||key.plaintext.byteLength!==32||key.keyId!==keyId
    ||!(key.ciphertext instanceof Uint8Array)||key.ciphertext.byteLength<16||key.ciphertext.byteLength>1024)refuse();
   dataKey=Buffer.from(key.plaintext);plain=Buffer.from(token);
   const nonce=randomBytes(12),c=createCipheriv('aes-256-gcm',dataKey,nonce);c.setAAD(aad(ctx));
   const sealed=Buffer.concat([c.update(plain),c.final(),c.getAuthTag()]);
   return Object.freeze({version:2 as const,keyId,wrappedKey:b64(key.ciphertext),nonce:b64(nonce),ciphertext:b64(sealed)});
  }catch{return refuse();}finally{dataKey?.fill(0);plain?.fill(0);if(key?.plaintext instanceof Uint8Array)key.plaintext.fill(0);}
 }
 async function open(binding:KmsBinding,e:KmsEnvelope){
  const ctx=context(binding);
  if(!e||e.version!==2||e.keyId!==keyId||Object.keys(e).sort().join()!=='ciphertext,keyId,nonce,version,wrappedKey')refuse();
  const unwrapped=await bounded(signal=>port.decrypt({keyId,ciphertext:bytes(e.wrappedKey,16,1024),encryptionContext:ctx},{signal}));
  let dataKey:Buffer|undefined,decoded:Buffer|undefined,tail:Buffer|undefined;
  try{
   if(!unwrapped||!(unwrapped.plaintext instanceof Uint8Array)||unwrapped.plaintext.byteLength!==32||unwrapped.keyId!==keyId)refuse();
   dataKey=Buffer.from(unwrapped.plaintext);
   const sealed=bytes(e.ciphertext,17,4096),d=createDecipheriv('aes-256-gcm',dataKey,bytes(e.nonce,12,12));d.setAAD(aad(ctx));d.setAuthTag(sealed.subarray(-16));
   decoded=d.update(sealed.subarray(0,-16));tail=d.final();
   const plain=Buffer.concat([decoded,tail]);
   if(!TOKEN.test(plain.toString())){plain.fill(0);refuse();}
   return plain;
  }catch{refuse();}finally{dataKey?.fill(0);decoded?.fill(0);tail?.fill(0);if(unwrapped?.plaintext instanceof Uint8Array)unwrapped.plaintext.fill(0);}
 }
 return Object.freeze({seal,
  async useAsync<T>(binding:KmsBinding,e:KmsEnvelope,operation:(token:string)=>Promise<T>):Promise<T>{
   const plain=await open(binding,e),token=plain.toString();
   try{const result=await operation(token);if(JSON.stringify(result??null).includes(token))refuse();return result;}catch{refuse();}finally{plain.fill(0);}
  },
  /** Compare-and-swap rotation target: re-seal under revision+1 (fresh data key). */
  async rewrap(binding:KmsBinding,e:KmsEnvelope,nextRevision:number){
   if(nextRevision!==binding.revision+1)refuse();
   const plain=await open(binding,e);try{return await seal({...binding,revision:nextRevision},plain.toString());}finally{plain.fill(0);}
  },
 });
}
