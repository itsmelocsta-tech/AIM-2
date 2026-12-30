import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

export function inspectRelease(root, candidate, androidMin = 36) {
  if (!/^[a-f0-9]{40}$/.test(candidate)) throw new Error('An exact 40-character Git commit is required.');
  if (!Number.isInteger(androidMin) || androidMin < 1) throw new Error('Invalid minimum Android target.');
  const has = p => existsSync(resolve(root,p));
  const read = p => readFileSync(resolve(root,p),'utf8');
  const safeJson = p => { try { return JSON.parse(read(p)); } catch { return null; } };
  const gates = [];
  const add = (platform, gate, status, evidence) => gates.push({platform,gate,status,evidence});
  const web = safeJson('public/manifest.webmanifest');
  const icons = [192,512].every(n => {
    const icon = web?.icons?.find(i => i.sizes === n+'x'+n && i.type === 'image/png');
    if (!icon || !/^\/[a-zA-Z0-9/_-]+\.png$/.test(icon.src) || !has('public'+icon.src)) return false;
    const b = readFileSync(resolve(root,'public'+icon.src));
    return b.length >= 24 && b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))
      && b.toString('ascii',12,16)==='IHDR' && b.readUInt32BE(16)===n && b.readUInt32BE(20)===n;
  });
  const manifestOk = Boolean(web?.id === '/' && web?.start_url === '/' && web?.scope === '/' && web?.name && web?.short_name
    && web?.display === 'standalone' && icons && has('index.html') && /rel=["']manifest["']\s+href=["']\/manifest\.webmanifest["']/.test(read('index.html')));
  add('web','Manifest, linked entry and PNG icon header dimensions', manifestOk?'PASS':'FAIL', 'Static source only; not device installation or complete PNG decode.');
  add('web','HTTPS, install/launch, safe offline and update behavior','NOT TESTED','Requires exact preview and physical Chrome/Safari tests. Never cache private API or auth data by default.');
  const gradle = has('android/app/build.gradle.kts') ? read('android/app/build.gradle.kts') : '';
  const target = Number(gradle.match(/\btargetSdk\s*=\s*(\d+)/)?.[1] ?? 0);
  add('android','Native target SDK',target>=androidMin?'PASS':'FAIL','Static target '+target+'; minimum '+androidMin+' (refresh official policy before store submission).');
  const test = safeJson('android/test-target.json');
  const originOk = /^https:\/\/aim-2-[a-z0-9]+-itsmelocsta-5904\.vercel\.app$/.test(test?.webOrigin ?? '');
  const targetOk = originOk && test?.webCommit===candidate;
  add('android','Debug web target matches candidate',targetOk?'PASS':'BLOCKED', 'Requires immutable reviewed preview of candidate; hash match alone does not prove deployment identity. Do not commit a debug target before its preview exists.');
  const offer = safeJson('play-launch-offer.json');
  add('android','Payments disabled in launch config',offer?.paymentsEnabled===false?'PASS':'FAIL','Static configuration only; live entitlement behavior unverified.');
  const signing = has('.github/workflows/android-release.yml');
  add('android','Signed release AAB','NOT TESTED',signing?'Manual signing workflow exists; no signed artifact, credential, signature, checksum or device proof validated.':'No existing signing workflow found.');
  add('ios','Native Xcode project',has('ios/App/App.xcodeproj/project.pbxproj')||has('ios/AIM.xcodeproj/project.pbxproj')?'NOT TESTED':'BLOCKED','Requires native Xcode target, permissions, auth, review of functionality, iOS SDK and physical testing.');
  add('ios','Validated signed archive and TestFlight','NOT TESTED','Requires verified Apple developer/team identity, signed archive and actual tester evidence.');
  for (const [gate,evidence] of [
    ['Actual CI and exact-head preview','Inspect actual GitHub check results and authenticated staging configuration; never trust a boolean or link alone.'],
    ['Auth, data isolation, accessibility and full journeys','Use exact-head Playwright and privacy-safe physical-device QA.'],
    ['Security, provider terms and zero-cost eligibility','Verify quotas, provider data policy, platform rules and commercial-use rights.'],
    ['Store review and promotion approval','Verify store-specific requirements, signing, owner authorization, current live version and known-good rollback.'],
    ['Production runtime and recovery','After authorized release, verify alias, smoke journeys and existing health/error signals.']
  ]) add('all',gate,'NOT TESTED',evidence);
  return {candidate,kind:'static inventory, not release approval',releaseVerdict:'HOLD',gates};
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = process.cwd();
  const candidate = execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
  const report = inspectRelease(root,candidate);
  process.stdout.write(JSON.stringify(report,null,2)+'\n');
  // Inventory is safe to run even if HOLD. This does not authorize a release.
  // A requested release-readiness check fails closed: independent live evidence is mandatory.
  if (process.argv.includes('--require-ready') && report.releaseVerdict !== 'PASS') process.exitCode=1;
}
