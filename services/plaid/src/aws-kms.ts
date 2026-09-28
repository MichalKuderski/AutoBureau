import {createHash} from 'node:crypto';
import {DecryptCommand,GenerateDataKeyCommand,KMSClient} from '@aws-sdk/client-kms';
import type {KmsCallOptions,KmsPort} from './kms-custody.js';

/** Explicit, short-lived federation from the dedicated Plaid runtime only.
 * No SDK default credential chain, environment lookup, static key or web identity
 * reuse. The composition root must verify the approved deployment role/subject.
 * This provider must enforce its own finite federation-I/O budget and retry policy:
 * the KMS SDK AbortSignal is not passed into the injected provider's internal I/O. */
export type PlaidAwsCredentialsProvider=()=>Promise<{
 accessKeyId:string;secretAccessKey:string;sessionToken:string;expiration:Date;
}>;
export interface AwsPlaidKmsConfig {
 keyArn:string;
 accountId:string;
 region:string;
 credentials:PlaidAwsCredentialsProvider;
 deadlineMs?:number;
}
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const bindingKeys=['purpose','version','environment','household','incarnation','item','providerItem','revision'];
const quiet=Object.freeze({trace(){},debug(){},info(){},warn(){},error(){}});
function refuse():never {throw new Error('Financial custody refused');}
function erase(value:unknown){
 if(value&&typeof value==='object'&&'Plaintext' in value&&value.Plaintext instanceof Uint8Array)value.Plaintext.fill(0);
}

function awsContext(value:Readonly<Record<string,string>>):Record<string,string>{
 if(!value||typeof value!=='object'||![Object.prototype,null].includes(Object.getPrototypeOf(value))
  ||Reflect.ownKeys(value).length!==bindingKeys.length
  ||!bindingKeys.every(k=>Object.hasOwn(value,k)&&!Object.getOwnPropertyDescriptor(value,k)?.get&&typeof value[k]==='string')
  ||value.purpose!=='pellum-financial-custody'||value.version!=='2'||value.environment!=='sandbox'
  ||!['household','incarnation','item'].every(k=>uuid.test(value[k]!))
  ||!/^[A-Za-z0-9_-]{1,256}$/.test(value.providerItem!)
  ||!/^[1-9][0-9]*$/.test(value.revision!)||String(Number(value.revision))!==value.revision
  ||!Number.isSafeInteger(Number(value.revision)))refuse();
 // AWS logs this map in CloudTrail. Hash the entire canonical, validated binding;
 // send neither raw local/provider identifiers nor any token in the AWS context.
 // The existing full-context GCM AAD and envelope v2 bytes remain unchanged.
 const binding=createHash('sha256').update('pellum-plaid-kms-context-v1\0')
  .update(JSON.stringify([...bindingKeys].sort().map(k=>[k,value[k]]))).digest('hex');
 return {purpose:'pellum-financial-custody',version:'2',environment:'sandbox',binding};
}

/** Dedicated symmetric-key adapter only; this constructs no deployed runtime.
 * Required runtime IAM actions: kms:GenerateDataKey and kms:Decrypt on keyArn,
 * with the exact purpose/version/environment/context-key conditions. No alias,
 * wildcard key, grant creation, DescribeKey, Encrypt or key administration.
 * One application attempt and one SDK attempt. Returned buffers are transferred
 * to createKmsCustody, which owns their disposal after each operation.
 */
export function createAwsPlaidKmsPort(config:AwsPlaidKmsConfig):KmsPort{
 const {keyArn,accountId,region,credentials}=config,deadlineMs=config.deadlineMs??5000;
 if(!/^[0-9]{12}$/.test(accountId)||!/^[a-z]{2}-[a-z]+-[1-9]$/.test(region)
  ||typeof keyArn!=='string'||keyArn.length>256
  ||!keyArn.startsWith(`arn:aws:kms:${region}:${accountId}:key/`)
  ||!uuid.test(keyArn.slice(`arn:aws:kms:${region}:${accountId}:key/`.length))
  ||typeof credentials!=='function'||!Number.isSafeInteger(deadlineMs)||deadlineMs<100||deadlineMs>10_000)refuse();
 const client=new KMSClient({region,endpoint:`https://kms.${region}.amazonaws.com`,maxAttempts:1,logger:quiet,
  credentials:async()=>{
   const value=await credentials();
   if(!value||typeof value.accessKeyId!=='string'||!value.accessKeyId||typeof value.secretAccessKey!=='string'||!value.secretAccessKey
    ||typeof value.sessionToken!=='string'||!value.sessionToken||!(value.expiration instanceof Date)
    ||!Number.isFinite(value.expiration.getTime())||value.expiration.getTime()<=Date.now()
    ||value.expiration.getTime()>Date.now()+3_600_000)refuse();
   return value;
  },
  requestHandler:{connectionTimeout:Math.min(1000,deadlineMs),requestTimeout:deadlineMs},
 });
 type KeyOutput={Plaintext?:Uint8Array|undefined;KeyId?:string|undefined;CiphertextBlob?:Uint8Array|undefined;EncryptionAlgorithm?:string|undefined};
 const send=(operation:(signal:AbortSignal)=>Promise<KeyOutput>,options?:KmsCallOptions)=>new Promise<KeyOutput>((resolve,reject)=>{
  const controller=new AbortController();let settled=false;
  const done=()=>{clearTimeout(timer);options?.signal?.removeEventListener('abort',stop);};
  const stop=()=>{if(settled)return;settled=true;done();controller.abort();reject(new Error('Financial custody refused'));};
  const timer=setTimeout(stop,deadlineMs);
  options?.signal?.addEventListener('abort',stop,{once:true});
  if(options?.signal?.aborted){stop();return;}
  // Bound the caller's wait, including time spent waiting for credentials, and
  // abort the SDK request. The provider's own I/O needs its independent bound.
  // If a transport still resolves late, dispose of plaintext before dropping it.
  Promise.resolve().then(()=>operation(controller.signal)).then(value=>{
   done();if(settled){erase(value);return;}settled=true;resolve(value);
  },()=>{stop();});
 });
 const port:KmsPort={
  async generateDataKey(input,options){
   if(input.keyId!==keyArn)refuse();
   const command=new GenerateDataKeyCommand({KeyId:keyArn,KeySpec:'AES_256',EncryptionContext:awsContext(input.encryptionContext)});
   const result=await send(signal=>client.send(command,{abortSignal:signal}),options);
   let transferred=false;
   try{
    if(result.KeyId!==keyArn||!(result.Plaintext instanceof Uint8Array)||result.Plaintext.byteLength!==32
     ||!(result.CiphertextBlob instanceof Uint8Array)||result.CiphertextBlob.byteLength<16||result.CiphertextBlob.byteLength>1024)refuse();
    transferred=true;return {plaintext:result.Plaintext,ciphertext:result.CiphertextBlob,keyId:keyArn};
   }catch{refuse();}finally{if(!transferred)erase(result);}
  },
  async decrypt(input,options){
   if(input.keyId!==keyArn||!(input.ciphertext instanceof Uint8Array)||input.ciphertext.byteLength<16||input.ciphertext.byteLength>1024)refuse();
   const command=new DecryptCommand({KeyId:keyArn,EncryptionAlgorithm:'SYMMETRIC_DEFAULT',
    CiphertextBlob:Uint8Array.from(input.ciphertext),EncryptionContext:awsContext(input.encryptionContext)});
   const result=await send(signal=>client.send(command,{abortSignal:signal}),options);
   let transferred=false;
   try{
    if(result.KeyId!==keyArn||result.EncryptionAlgorithm!=='SYMMETRIC_DEFAULT'
     ||!(result.Plaintext instanceof Uint8Array)||result.Plaintext.byteLength!==32)refuse();
    transferred=true;return {plaintext:result.Plaintext,keyId:keyArn};
   }catch{refuse();}finally{if(!transferred)erase(result);}
  },
 };
 return Object.freeze(port);
}
