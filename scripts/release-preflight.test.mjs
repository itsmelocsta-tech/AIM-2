import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { inspectRelease } from './release-preflight.mjs';
const sha = 'a'.repeat(40);
function fixture(fn) {
  const root = mkdtempSync(join(tmpdir(),'aim-release-'));
  const put = (name,content) => { const p=join(root,name); mkdirSync(dirname(p),{recursive:true});writeFileSync(p,content); };
  const json = (name,data) => put(name,JSON.stringify(data));
  try { return fn(root,put,json); } finally { rmSync(root,{recursive:true,force:true}); }
}
const by = (r,g) => r.gates.find(x=>x.gate===g);
test('fails closed with incomplete repository and refuses invalid candidate',()=>fixture(root=>{
  const r=inspectRelease(root,sha);
  assert.equal(r.releaseVerdict,'HOLD');
  assert.equal(by(r,'Native Xcode project').status,'BLOCKED');
  assert.throws(()=>inspectRelease(root,'main'),/exact/);
}));
test('checks manifest icon dimensions and rejects incorrect icon',()=>fixture((root,put,json)=>{
  put('index.html','<link rel="manifest" href="/manifest.webmanifest">');
  json('public/manifest.webmanifest',{id:'/',start_url:'/',scope:'/',name:'AIM',short_name:'AIM',display:'standalone',icons:[192,512].map(n=>({sizes:n+'x'+n,type:'image/png',src:'/brand/aim-'+n+'.png'}))});
  const imageHeader = n => {const b=Buffer.alloc(24);Buffer.from([137,80,78,71,13,10,26,10]).copy(b);b.write('IHDR',12);b.writeUInt32BE(n,16);b.writeUInt32BE(n,20);return b;};
  put('public/brand/aim-192.png',imageHeader(192));put('public/brand/aim-512.png',imageHeader(512));
  assert.equal(by(inspectRelease(root,sha),'Manifest, linked entry and PNG icon header dimensions').status,'PASS');
  put('public/brand/aim-512.png',imageHeader(256));
  assert.equal(by(inspectRelease(root,sha),'Manifest, linked entry and PNG icon header dimensions').status,'FAIL');
}));
test('blocks stale or unrelated preview targets and leaves signed release unverified',()=>fixture((root,put,json)=>{
  const gate='Debug web target matches candidate';
  put('android/app/build.gradle.kts','targetSdk = 36');
  json('android/test-target.json',{webOrigin:'https://aim-2-abc-itsmelocsta-5904.vercel.app',webCommit:'b'.repeat(40)});
  assert.equal(by(inspectRelease(root,sha),gate).status,'BLOCKED');
  json('android/test-target.json',{webOrigin:'https://example.com',webCommit:sha});
  assert.equal(by(inspectRelease(root,sha),gate).status,'BLOCKED');
  json('android/test-target.json',{webOrigin:'https://aim-2-abc-itsmelocsta-5904.vercel.app',webCommit:sha});
  assert.equal(by(inspectRelease(root,sha),gate).status,'PASS');
  assert.equal(by(inspectRelease(root,sha),'Signed release AAB').status,'NOT TESTED');
}));
test('enforces current configured API floor and disabled payments',()=>fixture((root,put,json)=>{
  put('android/app/build.gradle.kts','targetSdk = 36');
  json('play-launch-offer.json',{paymentsEnabled:false});
  assert.equal(by(inspectRelease(root,sha),'Native target SDK').status,'PASS');
  assert.equal(by(inspectRelease(root,sha,37),'Native target SDK').status,'FAIL');
  assert.equal(by(inspectRelease(root,sha),'Payments disabled in launch config').status,'PASS');
  json('play-launch-offer.json',{paymentsEnabled:true});
  assert.equal(by(inspectRelease(root,sha),'Payments disabled in launch config').status,'FAIL');
}));
