"""Run one participant per invocation: python3 scripts/aim_check.py run
Results stay in ~/.aim-first-action-v1.json. Use one facilitator machine.
Run bundle FILE.aab to measure local uncompressed DEX bytes.
AIM: python3 scripts/aim_check.py pilot | check evidence.json | test
Pilot: randomly assign 20 first-time testers in pairs. A: usual entry.
B: facilitator first shows the next unfinished action and duration from the
same plan. Start timer at entry. Record seconds to start the correct action
or null for abandonment/timeout. No names or plan content. Directional
signal only: at least two extra successes within 60 seconds in B.
Play: use app.aim.lifeos Android vitals daily P90, mobile/tablet, seven
consecutive complete days ending yesterday (pass report date YYYY-MM-DD
after filename for historical runs). Use Play RAM tier labels and GiB
for RSS+swap, MB for bitmaps. Supply every reported segment each day.
JSON: {"package":"app.aim.lifeos","versionCode":1,"dexMB":11,
"obfuscation":26,"optimization":"NA","shrinking":30,
"rows":[["2026-12-01",4,"background",0.5,60]]}
NA only for Play-unavailable optimization/shrinking. Use null for
nonapplicable metrics. Tier 0 and 17 represent below/above policy bands.
Source https://support.google.com/googleplay/android-developer/answer/18852573
"""
import json, sys, secrets
from datetime import date, timedelta

limits = {4:(2,1),6:(2.25,1.25),8:(2.25,1.5),12:(3.25,1.75),16:(4.25,2)}
bitmap = dict(foreground=None, service=200, background=200, cached=400)

def require(ok, label):
    if not ok:
        raise ValueError(label)

def number(x):
    return type(x) in (float,int) and 0 <= x < float('inf')

def check(data, today):
    require(data['package']=='app.aim.lifeos' and type(data['versionCode']) is int and data['versionCode']>0,'bundle identity')
    failures = []
    require(number(data['dexMB']), 'DEX size')
    if data['dexMB'] > 10:
        for key in ('obfuscation','optimization','shrinking'):
            v = data[key]
            if key!='obfuscation' and v=='NA':
                continue
            require(number(v) and v<=100,key)
            if v<25:
                failures.append(key)
    days = {str(today-timedelta(days=i)) for i in range(1,8)}
    seen = set()
    for day,tier,state,rss,mb in data['rows']:
        key = day,tier,state
        require(day in days and key not in seen and state in bitmap and
                type(tier) is int and tier in (*limits,0,17),'invalid or duplicate segment')
        seen.add(key)
        cap = limits[tier][int(state!='foreground')] if tier in limits and state!='cached' else None
        for metric,value,limit in [('RSS+swap GiB',rss,cap),('bitmap MB',mb,bitmap[state])]:
            if limit is not None:
                require(number(value),metric)
                if value>=limit:
                    failures.append([*key,metric,value,limit])
    for day in days:
        for state in bitmap:
            require(any(d==day and s==state and t in limits for d,t,s in seen),
                    f'missing {day} {state}; review unavailable segments manually')
    return failures

def pilot():
    rows=[]
    for i in range(10):
        for arm in secrets.SystemRandom().sample(['A','B'],2):
            rows.append(dict(slot=len(rows)+1,arm=arm,seconds='pending'))
    return rows

def score(rows):
    require(len(rows)==20 and sorted(r['slot'] for r in rows)==list(range(1,21)),'slots')
    totals={}
    for arm in 'AB':
        times=[r['seconds'] for r in rows if r['arm']==arm]
        require(len(times)==10 and all(t is None or number(t) for t in times),'incomplete pilot')
        totals[arm]=sum(t is not None and t<=60 for t in times)
    return totals,totals['B']-totals['A']>=2

def run():
    from pathlib import Path
    from time import monotonic
    import tempfile, os
    from contextlib import contextmanager
    target = Path.home()/'.aim-first-action-v1.json'
    template = Path(__file__).resolve().parents[1]/'docs'/'pilot-assignment.json'
    @contextmanager
    def session():
        lock = target.with_suffix('.lock')
        lock.mkdir()
        try:
            yield
        finally:
            lock.rmdir()
    with session():
        original = json.loads(template.read_text())
        rows = json.loads(target.read_text()) if target.exists() else original
        require(len(rows)==len(original)==20 and all(
            a['arm']==b['arm'] and a['slot']==b['slot']
            for a,b in zip(rows, original)), 'assignment mismatch')
        row = next((r for r in rows if r['seconds']=='pending'),None)
        if row is None:
            print(score(rows))
            return
        print('Slot', row['slot'], row['arm'], 'Use the same test plan with one unfinished priority.')
        print('Normal entry.' if row['arm']=='A' else 'At entry show the next action and duration.')
        input('Press Enter at entry. ')
        start = monotonic()
        answer = input('Enter at correct start; x for abandonment; q to cancel. ')
        elapsed = monotonic()-start
        if answer not in ('','x'):
            print('Cancelled; no record.')
            return
        row['seconds'] = elapsed if answer=='' and elapsed<=60 else None
        with tempfile.NamedTemporaryFile('w',dir=target.parent,delete=False) as f:
            json.dump(rows,f)
        os.replace(f.name,target)
        print('Saved',row['slot'],'of 20')
        if row['slot']==20:
            print(score(rows))

def bundle(path):
    from zipfile import ZipFile
    with ZipFile(path) as z:
        require('BundleConfig.pb' in z.namelist(),'expected Android App Bundle')
        size = sum(i.file_size for i in z.infolist()
                   if '/dex/' in i.filename and i.filename.endswith('.dex'))
        require(size>0,'no DEX')
        print('Local uncompressed DEX bytes:',size,'Verify size and coverage in Play.')

def test():
    today=date.today()
    x=dict(package='app.aim.lifeos',versionCode=1,dexMB=11,obfuscation=25,
           optimization='NA',shrinking=25,rows=[
           [str(today-timedelta(days=i)),t,s,0.4,50]
           for i in range(1,8) for t in limits for s in bitmap])
    assert not check(x,today)
    x['rows'][0][3]=2
    x['rows'][1][4]=201
    x['shrinking']=24
    assert len(check(x,today))==3
    x['rows']=x['rows'][20:]
    try:
        check(x,today)
    except ValueError:
        pass
    else:
        raise AssertionError('missing day accepted')
    rows=pilot()
    for r in rows:
        r['seconds']=60 if r['arm']=='B' else None
    assert score(rows)==({'A':0,'B':10},True)
    print('Synthetic tests passed')

if __name__=='__main__':
    try:
        cmd=sys.argv[1]
        if cmd=='run':
            run()
        elif cmd=='bundle':
            bundle(sys.argv[2])
        elif cmd=='test':
            test()
        elif cmd=='pilot':
            print(json.dumps(pilot(),indent=2))
        elif cmd in ('check','score'):
            with open(sys.argv[2]) as f:
                data=json.load(f)
            if cmd=='score':
                print('Success counts, pilot signal:',score(data))
            else:
                today=date.fromisoformat(sys.argv[3]) if len(sys.argv)>3 else date.today()
                result=check(data,today)
                print('Review limits:' if result else 'Below limits in supplied segments only; verify Play coverage.',result)
                sys.exit(int(bool(result)))
        else:
            print(__doc__)
    except (EOFError,ValueError,KeyError,IndexError,TypeError,OSError) as e:
        sys.exit('BLOCKED: '+str(e))
