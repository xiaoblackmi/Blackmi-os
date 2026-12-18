"""Log numeric readings locally. No proxy, redirects, keys in URLs or SSIDs in logs."""
import argparse,csv,getpass,http.client,json,time
from pathlib import Path
keys='uptime online napt clients channel rssi cpu heap min largest psram apKbps staKbps drop'.split()
def run(args):
    key=getpass.getpass('Admin key: ').strip()
    if len(key)!=32:raise SystemExit('Invalid key length')
    with open(args.csv,'x',newline='') as f:
        log=csv.writer(f)
        log.writerow(['unix','error',*keys])
        start=next_sample=time.monotonic()
        while True:
            t=time.time()
            conn=http.client.HTTPConnection(args.gateway,timeout=6)
            try:
                conn.request('GET','/api/status',headers={'X-Admin-Key':key})
                r=conn.getresponse()
                if r.status==401:raise SystemExit('Unauthorized')
                if r.status!=200:raise ValueError(r.status)
                d=json.loads(r.read(65536))
                log.writerow([int(t),'',*[int(d[k]) for k in keys]])
            except (OSError,ValueError,KeyError,http.client.HTTPException) as e:
                log.writerow([int(t),type(e).__name__,*['']*len(keys)])
            finally:conn.close()
            f.flush()
            if time.monotonic()-start>=args.hours*3600:break
            next_sample+=args.interval
            time.sleep(max(0,next_sample-time.monotonic()))
    summarize(args.csv)
def summarize(path):
    with open(path) as f:rows=list(csv.DictReader(f))
    ok=[{k:int(v) for k,v in row.items() if k!='error'} for row in rows if not row['error']]
    if not ok:raise SystemExit('No successful samples')
    print('samples',len(rows),'missing',len(rows)-len(ok),'offline',sum(not r['online'] for r in ok))
    print('hours spanned',(ok[-1]['unix']-ok[0]['unix'])/3600)
    print('uptime resets or time gaps',sum(abs((b['uptime']-a['uptime'])-(b['unix']-a['unix']))>10 for a,b in zip(ok,ok[1:])))
    for field in ['heap','largest','psram']:
        print(field,'first/min/last',ok[0][field],min(r[field] for r in ok),ok[-1][field])
if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('csv',type=Path)
    p.add_argument('--gateway',choices=['192.168.77.1','172.29.77.1'],default='192.168.77.1')
    p.add_argument('--hours',type=float,default=24)
    p.add_argument('--interval',type=int,default=60)
    p.add_argument('--report',action='store_true')
    args=p.parse_args()
    if args.interval<10 or args.hours<=0:p.error('Use a positive duration and interval >=10 s')
    if args.report:summarize(args.csv)
    else:run(args)
