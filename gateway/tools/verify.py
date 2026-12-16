"""Offline check of the image layout and embedded UI, independent of esptool."""
from pathlib import Path
import hashlib,struct
root=Path(__file__).resolve().parent.parent
d=root/'firmware'
for line in (d/'SHA256SUMS').read_text().splitlines():
    sha,path=line.split()
    assert hashlib.sha256((d/path).read_bytes()).hexdigest()==sha,path
full=(d/'blackmi-full-16MB.bin').read_bytes()
assert len(full)==16*1024**2
expected=bytearray(b'\xff'*len(full))
for offset,name in [(0x2000,'bootloader'),(0x8000,'partition-table'),(0x1e000,'ota_data_initial'),(0x20000,'blackmi')]:
    data=(d/(name+'.bin')).read_bytes()
    expected[offset:offset+len(data)]=data
assert expected==full,'merged image mismatch'
part=(d/'partition-table.bin').read_bytes()
for i,(name,off,size) in enumerate([('nvs',0x9000,0x15000),('otadata',0x1e000,0x2000),('ota_0',0x20000,0x400000),('ota_1',0x420000,0x400000)]):
    magic,t,sub,pos,n,label,flags=struct.unpack_from('<HBBII16sI',part,i*32)
    assert magic==0x50aa and pos==off and n==size and label.rstrip(b'\0').decode()==name
    if i>=2: assert t==0 and sub==0x10+i-2
app=(d/'blackmi.bin').read_bytes()
page=(root/'main/admin.html').read_bytes()
assert app[0]==0xe9 and page+b'\0' in app
assert len(page)<=30000 and len(app)<=1500000
print('Verified layout, partition sizes, embedded page and SHA-256')
print('app',len(app),'page',len(page),'full',len(full))
