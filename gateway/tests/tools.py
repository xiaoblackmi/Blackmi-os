from pathlib import Path
from subprocess import check_output
samples=Path('build/host')
for i,delay in enumerate([1,6]):
    (samples/str(i)).write_text(''.join(f'64 bytes from 192.0.2.2: icmp_seq={n} ttl=64 time={delay} ms\n' for n in range(1,100))+'100 packets transmitted, 99 received')
report=check_output(['python3','tools/latency.py',samples/'0',samples/'1'],text=True)
assert 'loss 1.000%' in report and 'P95 paired delta ms 5.0' in report
csv=samples/'synthetic.csv'
csv.write_text('unix,error,uptime,online,heap,largest,psram\n10,,1,1,5000,2500,1234\n70,,61,1,4900,2450,1234\n130,TimeoutError,,,,,\n190,,4,0,5100,3000,1234\n')
report=check_output(['python3','tools/soak.py',csv,'--report'],text=True)
assert 'missing 1 offline 1' in report and 'time gaps 1' in report
print('Synthetic analysis tool checks passed')
