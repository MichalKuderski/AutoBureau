import {readFileSync,readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {test} from 'node:test';
import assert from 'node:assert/strict';
const root=resolve(import.meta.dirname,'..');
const read=p=>readFileSync(resolve(root,p),'utf8');
const imports=s=>[...s.matchAll(/(?:from|import)\s*["']([^"']+)["']/g)].map(x=>x[1]).sort();
const ambient=s=>/\b(?:fetch|eval|Function|WebSocket|XMLHttpRequest|require)\s*\(|\bimport\s*\(|\b(?:process|globalThis|console)\s*[.[]/.test(s);
const financialAuthority=s=>/@autobureau\/plaid-boundary|services\/plaid|local-custody|kms-custody|aws-kms|@aws-sdk\/client-kms/.test(s);
const files=p=>readdirSync(resolve(root,p),{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(`${p}/${e.name}`):/\.[jt]sx?$/.test(e.name)?[`${p}/${e.name}`]:[]);
test('local financial custody remains dependency-free, synthetic-only and without ambient authority',()=>{
 const s=read('services/plaid/src/local-custody.ts');assert.deepEqual(imports(s),['node:crypto']);assert.equal(ambient(s),false);
 const dependencies=JSON.parse(read('services/plaid/package.json')).dependencies??{};
 assert.deepEqual(Object.keys(dependencies),['@aws-sdk/client-kms']);
 assert.match(dependencies['@aws-sdk/client-kms'],/^[0-9]+\.[0-9]+\.[0-9]+$/);
 for(const weakened of ['fetch("https://example.test")','console.log(token)','process.env.KEY','import("node:fs")'])assert.equal(ambient(s+'\n'+weakened),true);
 assert.notDeepEqual(imports(s+'\nimport db from "@autobureau/db"'),['node:crypto']);
});
test('the KMS-shaped custody seam takes its key service only by injection',()=>{
 const s=read('services/plaid/src/kms-custody.ts');assert.deepEqual(imports(s),['node:crypto']);assert.equal(ambient(s),false);
 assert.equal(/@aws-sdk|process\.env|new\s+KMS/.test(s),false);
});
test('ordinary app, document/model and database modules cannot import the financial decrypt seam',()=>{
 const all=[...files('apps/web/src'),...files('packages/db/src'),...files('services/ai/src'),...files('services/billing/src'),...files('apps/billing/src')].filter(p=>!p.endsWith('.test.ts')&&!p.endsWith('.test.tsx'));
 assert.deepEqual(all.filter(p=>financialAuthority(read(p))),[]);
});
test('the financial authority guard detects sibling compiled adapters and package import forms',()=>{
 const safe='import {createHash} from "node:crypto"; export const digest=value=>createHash("sha256").update(value).digest("hex");';
 assert.equal(financialAuthority(safe),false);
 for(const forbidden of [
  'import {createAwsPlaidKmsPort} from "../../plaid/dist/aws-kms.js";',
  'export {createAwsPlaidKmsPort} from "../../plaid/dist/aws-kms.js";',
  'const adapter=await import("../../plaid/dist/aws-kms.js");',
  'import {createAwsPlaidKmsPort} from "@autobureau/plaid-boundary/aws-kms";',
  'const custody=require("@autobureau/plaid-boundary/kms-custody");',
  'import {KMSClient} from "@aws-sdk/client-kms";',
  'const kms=require("@aws-sdk/client-kms");',
 ])assert.equal(financialAuthority(safe+'\n'+forbidden),true,forbidden);
});


test('the AWS financial adapter is a separate explicit subpath with no ambient credential or provider authority',()=>{
 const s=read('services/plaid/src/aws-kms.ts');
 assert.deepEqual(imports(s),['./kms-custody.js','@aws-sdk/client-kms','node:crypto']);assert.equal(ambient(s),false);
 assert.deepEqual(files('services/plaid/src').filter(p=>!p.endsWith('.test.ts')&&imports(read(p)).includes('@aws-sdk/client-kms')),['services/plaid/src/aws-kms.ts']);
 assert.match(s,/maxAttempts:1/);assert.match(s,/abortSignal:signal/);assert.match(s,/KeySpec:'AES_256'/);
 const exports=JSON.parse(read('services/plaid/package.json')).exports;
 assert.deepEqual(Object.keys(exports).sort(),['.','./aws-kms','./kms-custody']);
 assert.equal(exports['.'].default,'./dist/local-custody.js');
 assert.equal(exports['./aws-kms'].default,'./dist/aws-kms.js');
});
