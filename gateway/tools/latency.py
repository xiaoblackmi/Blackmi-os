"""Compare two LC_ALL=C Linux ping logs with the same sequence count."""
import re,math,sys
def parse(path):
    data=open(path).read()
    sent=int(re.search(r'(\d+) packets transmitted',data)[1])
    values={int(seq):float(ms) for seq,ms in re.findall(r'icmp_seq=(\d+).*?time=([0-9.]+) ms',data)}
    if not sent or not values:raise ValueError('No RTT samples')
    print(path,'n',len(values),'loss %.3f%%'%(100*(1-len(values)/sent)),'P95 ms',p95(values.values()))
    return sent,values
def p95(values):
    return sorted(values)[math.ceil(len(values)*.95)-1]
if __name__=='__main__':
    n,a=parse(sys.argv[1])
    m,b=parse(sys.argv[2])
    if m!=n:raise ValueError('Sample counts differ')
    both=a.keys() & b.keys()
    if not both:raise ValueError('No common sequences')
    print('P95 paired delta ms',round(p95([b[k]-a[k] for k in both]),3),'pairs',len(both))
