import {createHash,randomUUID} from 'node:crypto';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {createAwsPlaidKmsPort,type PlaidAwsCredentialsProvider} from './aws-kms.js';
import {createKmsCustody} from './kms-custody.js';

// SDK double only. These assertions prove request/response/timeout behavior,
// never key existence, IAM enforcement, federation or real AWS encryption.
const sdk=vi.hoisted(()=>({send:vi.fn(),configs:[] as Record<string,unknown>[]}));
vi.mock('@aws-sdk/client-kms',()=>({
 KMSClient:class{constructor(config:Record<string,unknown>){sdk.configs.push(config);}send=sdk.send;},
 GenerateDataKeyCommand:class{constructor(readonly input:Record<string,unknown>){}},
 DecryptCommand:class{constructor(readonly input:Record<string,unknown>){}},
}));
const accountId='111122223333',region='us-east-2';
const keyArn=`arn:aws:kms:${region}:${accountId}:key/11111111-2222-4333-8444-555555555555`;
const context=()=>({purpose:'pellum-financial-custody',version:'2',environment:'sandbox',
 household:'11111111-2222-4333-8444-555555555555',incarnation:'22222222-2222-4333-8444-555555555555',
 item:'33333333-2222-4333-8444-555555555555',providerItem:'public_fixture_item',revision:'1'});
const credentials=async()=>({accessKeyId:'public-test-identity',secretAccessKey:'public-test-secret',
 sessionToken:'public-test-session',expiration:new Date(Date.now()+60_000)});
const config=()=>({accountId,region,keyArn,credentials,deadlineMs:100});
const response=()=>({KeyId:keyArn,Plaintext:Uint8Array.from({length:32},()=>7),CiphertextBlob:new Uint8Array(32)});
const command=()=>sdk.send.mock.calls.at(-1)![0] as {input:Record<string,unknown>};
// Exercise the real configured credential wrapper through the public port. This
// double models signing before transport and honoring an aborted signal; it does
// not prove the installed SDK's signing/transport pipeline or cancel provider I/O.
function credentialPipeline(){
 const transport=vi.fn(()=>response());
 sdk.send.mockImplementation(async(_command:unknown,options:{abortSignal:AbortSignal})=>{
  const provider=sdk.configs.at(-1)!.credentials as PlaidAwsCredentialsProvider;
  await provider();
  if(options.abortSignal.aborted)throw new Error('public SDK double: aborted before transport');
  return transport();
 });
 return transport;
}
beforeEach(()=>{sdk.send.mockReset();sdk.configs.length=0;});
afterEach(()=>{vi.useRealTimers();});

it('uses the exact full key ARN, one SDK attempt, explicit temporary credentials and no SDK logger',async()=>{
 const key=response();sdk.send.mockResolvedValue(key);
 const port=createAwsPlaidKmsPort(config());
 const result=await port.generateDataKey({keyId:keyArn,encryptionContext:context()});
 expect(result.plaintext).toBe(key.Plaintext);
 expect(sdk.configs[0]).toMatchObject({region,endpoint:'https://kms.us-east-2.amazonaws.com',maxAttempts:1,
  requestHandler:{connectionTimeout:100,requestTimeout:100}});
 expect(typeof sdk.configs[0]!.credentials).toBe('function');
 expect(command().input).toMatchObject({KeyId:keyArn,KeySpec:'AES_256'});
 expect(Object.keys(command().input).sort()).toEqual(['EncryptionContext','KeyId','KeySpec']);
 expect(sdk.send).toHaveBeenCalledTimes(1);
 result.plaintext.fill(0);
});

it('preserves envelope v2 and the original GCM binding while custody disposes every returned key',async()=>{
 const outputs:Uint8Array[]=[];
 sdk.send.mockImplementation(async()=>{const result={...response(),EncryptionAlgorithm:'SYMMETRIC_DEFAULT'};outputs.push(result.Plaintext);return result;});
 const c=context(),binding={environment:'sandbox' as const,householdId:c.household,incarnationId:c.incarnation,
  itemId:c.item,providerItemId:c.providerItem,revision:1};
 const custody=createKmsCustody(createAwsPlaidKmsPort(config()),keyArn),token=['access','sandbox','public_'+randomUUID()].join('-');
 const envelope=await custody.seal(binding,token);expect(envelope).toMatchObject({version:2,keyId:keyArn});
 expect(JSON.stringify(envelope)).not.toContain(token);
 expect(await custody.useAsync(binding,envelope,async value=>value===token)).toBe(true);
 expect(outputs).toHaveLength(2);expect(outputs.every(bytes=>[...bytes].every(v=>v===0))).toBe(true);
});

it('hashes every full binding field before the AWS request and uses the same map for decrypt',async()=>{
 const c=context(),wrapped=response();sdk.send.mockResolvedValue(wrapped);
 const port=createAwsPlaidKmsPort(config());
 await port.generateDataKey({keyId:keyArn,encryptionContext:c});
 const observed=command().input.EncryptionContext;
 const binding=createHash('sha256').update('pellum-plaid-kms-context-v1\0')
  .update(JSON.stringify(Object.keys(c).sort().map(k=>[k,c[k as keyof typeof c]]))).digest('hex');
 expect(observed).toEqual({purpose:c.purpose,version:'2',environment:'sandbox',binding});
 for(const field of ['household','incarnation','item','providerItem'] as const)expect(JSON.stringify(observed)).not.toContain(c[field]);
 sdk.send.mockResolvedValue({...wrapped,EncryptionAlgorithm:'SYMMETRIC_DEFAULT'});
 await port.decrypt({keyId:keyArn,ciphertext:wrapped.CiphertextBlob,encryptionContext:c});
 expect(command().input).toMatchObject({KeyId:keyArn,EncryptionAlgorithm:'SYMMETRIC_DEFAULT',EncryptionContext:observed});
 expect(Object.keys(command().input).sort()).toEqual(['CiphertextBlob','EncryptionAlgorithm','EncryptionContext','KeyId']);
 wrapped.Plaintext.fill(0);
});

it.each(['household','incarnation','item','providerItem','revision'] as const)('changes the AWS binding digest when %s changes',async field=>{
 sdk.send.mockImplementation(async()=>response());const port=createAwsPlaidKmsPort(config()),c=context();
 await port.generateDataKey({keyId:keyArn,encryptionContext:c});const initial=command().input.EncryptionContext;
 const changed={...c,[field]:field==='revision'?'2':field==='providerItem'?'another_public_fixture':'44444444-2222-4333-8444-555555555555'};
 await port.generateDataKey({keyId:keyArn,encryptionContext:changed});expect(command().input.EncryptionContext).not.toEqual(initial);
});

it('refuses aliases, wrong account or region, other key ids, environments and malformed bindings before sending',async()=>{
 for(const update of [{keyArn:'alias/pellum-stg-plaid-custody'},{accountId:'999999999999'},{region:'us-west-2'}])
  expect(()=>createAwsPlaidKmsPort({...config(),...update})).toThrow('Financial custody refused');
 const port=createAwsPlaidKmsPort(config());
 await expect(port.generateDataKey({keyId:'alias/other',encryptionContext:context()})).rejects.toThrow('Financial custody refused');
 for(const update of [{environment:'local-synthetic-sandbox'},{environment:'production'},{revision:'-1'},{revision:'01'},{unknown:'value'}])
  await expect(port.generateDataKey({keyId:keyArn,encryptionContext:{...context(),...update}})).rejects.toThrow('Financial custody refused');
 expect(sdk.send).not.toHaveBeenCalled();
});

it.each(['key','size','wrapped-size'] as const)('zeroes malformed GenerateDataKey plaintext for %s without leaking provider detail',async which=>{
 const result=response();if(which==='key')result.KeyId=keyArn.replace('11111111-','99999999-');
 if(which==='size')result.Plaintext=new Uint8Array(31).fill(7);
 if(which==='wrapped-size')result.CiphertextBlob=new Uint8Array(1025);
 sdk.send.mockResolvedValue(result);const port=createAwsPlaidKmsPort(config());
 await expect(port.generateDataKey({keyId:keyArn,encryptionContext:context()})).rejects.toThrow(/^Financial custody refused$/);
 expect([...result.Plaintext].every(v=>v===0)).toBe(true);
});

it('refuses and zeroes decrypt outputs from a different key or algorithm',async()=>{
 const port=createAwsPlaidKmsPort(config());
 for(const update of [{KeyId:'alias/other',EncryptionAlgorithm:'SYMMETRIC_DEFAULT'},{EncryptionAlgorithm:'RSAES_OAEP_SHA_256'}]){
  const result={...response(),...update};sdk.send.mockResolvedValue(result);
  await expect(port.decrypt({keyId:keyArn,ciphertext:new Uint8Array(32),encryptionContext:context()})).rejects.toThrow(/^Financial custody refused$/);
  expect([...result.Plaintext].every(v=>v===0)).toBe(true);
 }
});

it.each([['generate','deadline'],['generate','caller'],['decrypt','deadline'],['decrypt','caller']] as const)('aborts %s on %s and zeroes late plaintext even when SDK transport ignores cancellation',async (operation,cause)=>{
 vi.useFakeTimers();let finish!:(value:ReturnType<typeof response>)=>void;
 sdk.send.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
 const port=createAwsPlaidKmsPort(config()),caller=new AbortController();
 const pending=operation==='generate'?port.generateDataKey({keyId:keyArn,encryptionContext:context()},{signal:caller.signal}):
  port.decrypt({keyId:keyArn,ciphertext:new Uint8Array(32),encryptionContext:context()},{signal:caller.signal});
 const refused=expect(pending).rejects.toThrow(/^Financial custody refused$/);
 await Promise.resolve();
 const signal=sdk.send.mock.calls[0]![1].abortSignal as AbortSignal;
 if(cause==='deadline')await vi.advanceTimersByTimeAsync(100);else caller.abort();
 await refused;expect(signal.aborted).toBe(true);expect(sdk.send).toHaveBeenCalledTimes(1);
 const late=response();finish(late);await vi.advanceTimersByTimeAsync(0);
 expect([...late.Plaintext].every(v=>v===0)).toBe(true);
});

it('does not send an already-aborted call or propagate raw SDK errors',async()=>{
 const port=createAwsPlaidKmsPort(config()),controller=new AbortController();controller.abort();
 await expect(port.generateDataKey({keyId:keyArn,encryptionContext:context()},{signal:controller.signal})).rejects.toThrow(/^Financial custody refused$/);
 expect(sdk.send).not.toHaveBeenCalled();
 sdk.send.mockRejectedValue(new Error('provider-detail-must-not-escape'));
 await expect(port.generateDataKey({keyId:keyArn,encryptionContext:context()})).rejects.toThrow(/^Financial custody refused$/);
 expect(sdk.send).toHaveBeenCalledTimes(1);
});

it('resolves a valid explicit temporary session through the configured wrapper exactly once',async()=>{
 const provider=vi.fn(credentials),transport=credentialPipeline();
 const port=createAwsPlaidKmsPort({...config(),credentials:provider});
 const result=await port.generateDataKey({keyId:keyArn,encryptionContext:context()});
 try{
  expect(provider).toHaveBeenCalledTimes(1);expect(sdk.send).toHaveBeenCalledTimes(1);
  expect(transport).toHaveBeenCalledTimes(1);expect(result.keyId).toBe(keyArn);
 }finally{result.plaintext.fill(0);}
});

const invalidCredentials=[
 ...(['accessKeyId','secretAccessKey','sessionToken'] as const).flatMap(field=>
  (['missing','empty','non-string'] as const).map(kind=>({name:field+'-'+kind,field,kind}))),
 ...(['missing-expiration','expired','invalid-date','non-date','overlong'] as const).map(kind=>({name:kind,field:'expiration' as const,kind})),
];
it.each(invalidCredentials)('refuses $name in the actual credential wrapper before transport',async({field,kind})=>{
 const invalid:Record<string,unknown>={...await credentials()};
 if(kind==='missing'||kind==='missing-expiration')delete invalid[field];
 else if(kind==='empty')invalid[field]='';
 else if(kind==='non-string')invalid[field]=7;
 else if(kind==='expired')invalid.expiration=new Date(Date.now()-1);
 else if(kind==='invalid-date')invalid.expiration=new Date(Number.NaN);
 else if(kind==='non-date')invalid.expiration='public-not-a-Date';
 else if(kind==='overlong')invalid.expiration=new Date(Date.now()+7_200_000);
 const provider=vi.fn(async()=>invalid as unknown as Awaited<ReturnType<PlaidAwsCredentialsProvider>>);
 const transport=credentialPipeline(),port=createAwsPlaidKmsPort({...config(),credentials:provider});
 await expect(port.generateDataKey({keyId:keyArn,encryptionContext:context()})).rejects.toThrow(/^Financial custody refused$/);
 expect(provider).toHaveBeenCalledTimes(1);expect(sdk.send).toHaveBeenCalledTimes(1);
 expect(transport).not.toHaveBeenCalled();
});

it('coarsens a private credential-provider failure without retrying or reaching transport',async()=>{
 const provider=vi.fn(async()=>{throw new Error('public-test-private-federation-detail');});
 const transport=credentialPipeline(),port=createAwsPlaidKmsPort({...config(),credentials:provider});
 await expect(port.generateDataKey({keyId:keyArn,encryptionContext:context()})).rejects.toThrow(/^Financial custody refused$/);
 expect(provider).toHaveBeenCalledTimes(1);expect(sdk.send).toHaveBeenCalledTimes(1);
 expect(transport).not.toHaveBeenCalled();
});

it.each(['deadline','caller'] as const)('bounds the wait on unresolved credentials at %s and signals abort before late resolution',async cause=>{
 vi.useFakeTimers();let finish:((value:Awaited<ReturnType<PlaidAwsCredentialsProvider>>)=>void)|undefined;
 const provider=vi.fn(()=>new Promise<Awaited<ReturnType<PlaidAwsCredentialsProvider>>>(resolve=>{finish=resolve;}));
 const transport=credentialPipeline(),port=createAwsPlaidKmsPort({...config(),credentials:provider}),caller=new AbortController();
 const pending=port.generateDataKey({keyId:keyArn,encryptionContext:context()},{signal:caller.signal});
 const completion:{state:'pending'|'resolved'|'rejected';error?:unknown}={state:'pending'};
 const observed=pending.then(value=>{value.plaintext.fill(0);completion.state='resolved';},error=>{completion.state='rejected';completion.error=error;});
 try{
  await vi.advanceTimersByTimeAsync(0);
  expect(provider).toHaveBeenCalledTimes(1);expect(transport).not.toHaveBeenCalled();
  const signal=sdk.send.mock.calls[0]![1].abortSignal as AbortSignal;
  if(cause==='deadline')await vi.advanceTimersByTimeAsync(100);else caller.abort();
  await vi.advanceTimersByTimeAsync(0);
  // Assert completion before awaiting it: removing the deadline must produce an
  // assertion failure here, not a hanging test that times out in the harness.
  expect(completion.state).toBe('rejected');expect(completion.error).toBeInstanceOf(Error);
  expect((completion.error as Error).message).toBe('Financial custody refused');
  expect(signal.aborted).toBe(true);expect(transport).not.toHaveBeenCalled();
 }finally{
  // The injected function itself was not cancelled. Its late completion must not
  // start the modeled SDK transport; actual federation cancellation is separate.
  if(finish)finish(await credentials());await vi.advanceTimersByTimeAsync(0);
 }
 await observed;
 expect(provider).toHaveBeenCalledTimes(1);expect(sdk.send).toHaveBeenCalledTimes(1);
 expect(transport).not.toHaveBeenCalled();
});
