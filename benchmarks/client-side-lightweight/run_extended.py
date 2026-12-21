import argparse,csv,json,os,platform,random,statistics,subprocess,sys,threading,time
from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parent
os.chdir(ROOT)
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass

VERSION='B-2026-12-21-v3'  # v2: numHands configurable (default 2), target-hand selection

def case(id,mode,width=1280,fps=30,delegate='CPU',throttle=1):
    return dict(id=id,mode=mode,width=width,fps=fps,delegate=delegate,throttle=throttle)

def res(w):return w*9//16

def suite_for(name):
    if name=='check':
        return [case('C0','baseline'),case('C1','main'),case('C2','worker'),case('C3','rtc'),case('C4','main',640),case('C5','main',throttle=4),case('C6','worker',640),case('C7','worker',throttle=4)]
    if name in ('B1','B1-core'):
        mode='ai-worker-filter' if name=='B1' else 'ai-worker'
        return [case(f'{name}-{res(w)}p-{fps}',mode,w,fps) for w in (320,640,1280) for fps in (5,10,15,20,30)]
    if name=='B2':
        return [case('B2-RTC','rtc')]+[case(f'B2-{res(w)}p-{fps}','rtc-ai-worker',w,fps) for w,fps in ((320,10),(320,15),(640,10),(640,15),(640,20),(1280,30))]
    if name=='B5':
        return [case(f'B5-{mode}-{res(w)}p-{fps}-{d}',mode,w,fps,d) for mode,w,fps in (('ai-main',640,15),('ai-worker-filter',640,15),('ai-worker-filter',1280,30)) for d in ('CPU','GPU')]
    if name=='B6':
        return [case('B6-RTC','rtc'),case('B6-360p10','rtc-ai-worker',640,10),case('B6-360p15','rtc-ai-worker',640,15)]
    if name=='B7':
        return [case(f'B7-{res(w)}p-{fps}','ai-worker-filter',w,fps) for w,fps in ((1280,30),(640,10),(640,15),(320,10))]
    raise ValueError(name)

class ResourceSampler:
    # Samples the Python runner's descendant processes (Playwright + Chromium).
    # RSS sum may double-count shared pages; CPU 100% = one logical core.
    def __init__(self):
        import psutil
        self.root=psutil.Process();self.psutil=psutil;self.stop=threading.Event();self.samples=[];self.known={}
        self.thread=threading.Thread(target=self.run,daemon=True)
    def run(self):
        while not self.stop.is_set():
            cpu=rss=0;count=0;next_known={}
            for child in self.root.children(recursive=True):
                try:
                    key=(child.pid,child.create_time());proc=self.known.get(key,child)
                    cpu+=proc.cpu_percent(None);rss+=proc.memory_info().rss;count+=1;next_known[key]=proc
                except (self.psutil.NoSuchProcess,self.psutil.AccessDenied):pass
            self.known=next_known
            if count:self.samples.append(dict(elapsed_s=time.monotonic()-self.start_time,cpu_pct=cpu,rss_mb=rss/1e6,processes=count))
            self.stop.wait(1)
    def __enter__(self):
        self.start_time=time.monotonic();self.thread.start();return self
    def __exit__(self,*args):
        self.stop.set();self.thread.join(timeout=3)
    def summary(self):
        valid=self.samples[1:]
        return dict(tree_cpu_mean_pct=statistics.mean([x['cpu_pct'] for x in valid]) if valid else None,tree_rss_peak_mb=max([x['rss_mb'] for x in self.samples],default=None))

def write_json(path, data):
    tmp = path.with_name(path.name + '.tmp')
    tmp.write_text(json.dumps(data, indent=2))
    tmp.replace(path)

def main():
    p=argparse.ArgumentParser()
    p.add_argument('--suite',choices=['check','B1','B1-core','B2','B5','B6','B7'],required=True)
    p.add_argument('--only',nargs='+',help='Run only these exact case IDs')
    p.add_argument('--list',action='store_true',help='List case IDs and exit')
    p.add_argument('--seconds',type=float,default=40);p.add_argument('--warmup',type=float,default=5);p.add_argument('--repeats',type=int,default=3)
    p.add_argument('--chromium',default=os.environ.get('CHROMIUM_PATH',''));p.add_argument('--video');p.add_argument('--output');p.add_argument('--resume',action='store_true')
    p.add_argument('--target-hand',choices=['any','Left','Right'],default='any',help="Person's real exercising hand");p.add_argument('--num-hands',type=int,choices=[1,2],default=2);p.add_argument('--headed',action='store_true',help='Visible browser window (real GPU); default headless');p.add_argument('--resources',action='store_true');p.add_argument('--record-landmarks',action='store_true')
    args=p.parse_args();suite=suite_for(args.suite)
    if args.only:
        if not set(args.only).issubset({c['id'] for c in suite}):p.error('Unknown case ID; use --list')
        suite=[c for c in suite if c['id'] in args.only]
    if args.list:
        for c in suite:print(c)
        return
    if not args.output:p.error('--output is required')
    if args.seconds<=0 or args.warmup<0 or args.repeats<1:p.error('Invalid duration/repeats')
    if args.suite!='check' and not args.video:p.error('Use --video for AI suites')
    if args.video:
        args.video=str(Path(args.video).resolve())
        if not Path(args.video).is_file():p.error('Video does not exist: '+args.video)
    if args.suite=='B7':args.record_landmarks=True
    if args.suite=='B6':args.resources=True
    if args.resources:
        try:import psutil
        except ImportError:p.error('Install psutil: python -m pip install psutil')
    out=Path(args.output);out.mkdir(parents=True,exist_ok=True)
    server=ThreadingHTTPServer(('127.0.0.1',0),Quiet);threading.Thread(target=server.serve_forever,daemon=True).start();url=f'http://127.0.0.1:{server.server_port}'
    rows=[];errors=[]
    old_meta=None
    raw_path=out/'raw.json'
    if args.resume:
        if raw_path.exists():
            rows=json.loads(raw_path.read_text())
        if (out/'errors.json').exists():
            errors=json.loads((out/'errors.json').read_text())
        if (out/'environment.json').exists():
            old_meta=json.loads((out/'environment.json').read_text())
        elif rows or errors:
            p.error('Existing results have no environment.json; back them up before starting a new run.')
    elif any((out/f).exists() for f in ('raw.json','errors.json','raw.csv','summary.csv')):
        p.error('Output already contains results. Use --resume or a new --output directory.')
    allowed={(c['id'],rep) for c in suite for rep in range(1,args.repeats+1)}
    done={(r['id'],r['repeat']) for r in rows}
    if len(done)!=len(rows) or not done.issubset(allowed) or any((e['id'],e['repeat']) not in allowed for e in errors):
        p.error('Existing test IDs/repeats do not match the requested suite, or contain duplicates.')
    errors=[e for e in errors if (e['id'],e['repeat']) not in done]
    if args.resume:
        print(f'Resume: {len(done)}/{len(allowed)} successful runs already saved; {len(allowed)-len(done)} remaining.',flush=True)
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=args.chromium or None,headless=not args.headed,args=['--no-sandbox','--autoplay-policy=no-user-gesture-required','--disable-dev-shm-usage','--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows'])
        meta={'browser':browser.version,'platform':platform.platform(),'cpu':platform.processor(),'logical_cpus':os.cpu_count(),'seconds':args.seconds,'warmup':args.warmup,'repeats':args.repeats,'source':str(args.video) if args.video else 'synthetic 1280x720 30 fps VP9 testsrc2','throttle':'CDP Emulation.setCPUThrottlingRate; renderer emulation, not physical mobile; worker throttling not guaranteed','run_order':'seeded shuffle per repeat','user_agent':None,'version':VERSION,'suite':args.suite,'cases':suite,'resources':args.resources,'record_landmarks':args.record_landmarks,'target_hand':args.target_hand,'num_hands':args.num_hands,'headed':args.headed,'resource_scope':'full page evaluation, including initialization and warm-up; descendant processes; RSS sum may double-count shared pages; CPU 100% = one core'}
        if old_meta:
            for k in ('seconds','warmup','repeats','source','browser','platform','cpu','logical_cpus','version','suite','cases','resources','record_landmarks','target_hand','num_hands','headed'):
                a,b=old_meta.get(k),meta.get(k)
                if k=='source' and args.video:
                    a,b=str(Path(a).resolve()),str(Path(b).resolve())
                if a!=b:
                    p.error(f'Resume mismatch for {k}: old={a!r}, new={b!r}. Use the same settings or a new output directory.')
            meta['user_agent']=old_meta.get('user_agent')
        for rep in range(1,args.repeats+1):
            order=suite.copy();random.Random(42+rep).shuffle(order)
            for case in order:
                key=(case['id'],rep)
                if key in done:
                    print(case['id'],rep,'SKIP (already successful)',flush=True)
                    continue
                page=browser.new_page(viewport={'width':1280,'height':900})
                try:
                    cdp=page.context.new_cdp_session(page);cdp.send('Emulation.setCPUThrottlingRate',{'rate':case.get('throttle',1)});cdp.send('Performance.enable');page.goto(url,wait_until='load');page.wait_for_function('typeof window.runBenchmark === "function"');meta['user_agent']=page.evaluate('navigator.userAgent');cfg={'width':1280,'fps':30,'seconds':args.seconds,'warmup':args.warmup,'recordLandmarks':args.record_landmarks,'targetHand':args.target_hand,'numHands':args.num_hands,**case}
                    if args.video:
                        page.locator('#file').set_input_files(args.video);cfg['source']='file'
                    if os.environ.get('MP_BASE'):cfg['base']=os.environ['MP_BASE']
                    if os.environ.get('MP_MODEL'):cfg['model']=os.environ['MP_MODEL']
                    before={x['name']:x['value'] for x in cdp.send('Performance.getMetrics')['metrics']}
                    t=time.monotonic();sampler=ResourceSampler() if args.resources else None
                    timeout_ms=int((args.seconds+args.warmup+120)*1000)
                    def evaluate():
                        return page.evaluate('([c,ms]) => Promise.race([window.runBenchmark(c),new Promise((_,reject)=>setTimeout(()=>reject(Error("Benchmark timed out")),ms))])',[cfg,timeout_ms])
                    if sampler:
                        with sampler:r=evaluate()
                    else:r=evaluate()
                    elapsed=time.monotonic()-t;after={x['name']:x['value'] for x in cdp.send('Performance.getMetrics')['metrics']}
                    expected=case['delegate'] if case['mode'] in ('ai-main','ai-worker','ai-worker-filter','rtc-ai-worker') else None
                    if r.get('delegate')!=expected or (expected and r.get('inference_p50_ms') is None) or (not expected and r.get('inference_p50_ms') is not None):raise RuntimeError('Workload validation failed: '+str(r.get('delegate')))
                    if expected and not r.get('processed_fps'):raise RuntimeError('No processed AI frames')
                    if args.record_landmarks:
                        frames=r.pop('landmark_frames',[])
                        write_json(out/f"landmarks_{case['id']}_r{rep}.json",frames)
                    if sampler:
                        r.update(sampler.summary());write_json(out/f"resources_{case['id']}_r{rep}.json",sampler.samples)
                    r.update(id=case['id'],repeat=rep,cpu_throttle=case.get('throttle',1),whole_run_elapsed_s=elapsed,cdp_task_duration_s=after.get('TaskDuration',0)-before.get('TaskDuration',0),js_heap_mb=after.get('JSHeapUsedSize',0)/1e6)
                    rows.append(r);done.add(key);errors=[e for e in errors if (e['id'],e['repeat'])!=key];print(case['id'],rep,'OK',round(r['video_fps'],1),round(r['processed_fps'] or 0,1),r['rtc_decoded_fps'],flush=True)
                except Exception as e:errors=[old for old in errors if (old['id'],old['repeat'])!=key];errors.append({'id':case['id'],'repeat':rep,'error':str(e)});print(case['id'],rep,'ERROR',str(e)[:250],flush=True)
                finally:
                    try:
                        write_json(out/'environment.json',meta);write_json(out/'raw.json',rows);write_json(out/'errors.json',errors)
                    finally:
                        page.close()
        write_json(out/'environment.json',meta);write_json(out/'raw.json',rows);write_json(out/'errors.json',errors)
        browser.close()
    server.shutdown()
    if rows:
        with (out/'raw.csv').open('w',newline='') as f:w=csv.DictWriter(f,fieldnames=list(rows[0]));w.writeheader();w.writerows(rows)
        summaries=[]
        for case in suite:
            rs=[r for r in rows if r['id']==case['id']];s={'id':case['id'],'mode':case['mode'],'width':case.get('width',1280),'target_fps':case.get('fps',30),'delegate':case['delegate'] if case['mode'] in ('ai-main','ai-worker','ai-worker-filter','rtc-ai-worker') else None,'throttle':case.get('throttle',1),'successful_runs':len(rs),'failed_runs':sum(e['id']==case['id'] for e in errors)}
            for k in ['video_fps','video_callback_fps','ui_raf_fps','ui_gap_p95_ms','processed_fps','busy_skip_pct','processing_p50_ms','processing_p95_ms','compute_p50_ms','inference_p50_ms','inference_p95_ms','hand_detected_pct','target_hand_pct','init_ms','e2e_capture_p50_ms','e2e_capture_p95_ms','e2e_callback_p50_ms','e2e_callback_p95_ms','asset_transfer_kb','long_tasks','long_task_ms','rtc_connect_ms','rtc_decoded_fps','rtc_dropped_frames','rtc_video_mbps','rtc_data_rtt_p50_ms','rtc_data_rtt_p95_ms','rtc_audio_bytes_a','rtc_audio_bytes_b','rtc_metadata_sent','rtc_metadata_received','rtc_metadata_ack','rtc_metadata_skipped','rtc_metadata_kbps','tree_cpu_mean_pct','tree_rss_peak_mb','cdp_task_duration_s','js_heap_mb']:
                vals=[r[k] for r in rs if r.get(k) is not None];s[k]=round(statistics.median(vals),3) if vals else None
            summaries.append(s)
        with (out/'summary.csv').open('w',newline='') as f:w=csv.DictWriter(f,fieldnames=list(summaries[0]));w.writeheader();w.writerows(summaries)
if __name__=='__main__':main()
