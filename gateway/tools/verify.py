"""Offline check of the image layout and embedded UI, independent of esptool."""
from pathlib import Path
import hashlib,re,struct
if not __debug__:
    raise SystemExit("Run without python -O to enable verification")
root=Path(__file__).resolve().parent.parent
d=root/'firmware'
required={'blackmi-full-16MB.bin','blackmi.bin','bootloader.bin','partition-table.bin','ota_data_initial.bin'}
for line in (d/'SHA256SUMS').read_text().splitlines():
    sha,path=line.split()
    assert path in required, path
    required.remove(path)
    assert hashlib.sha256((d/path).read_bytes()).hexdigest()==sha,path
assert not required, required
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
# ESP-IDF v5.5.5 esp_image_header_t followed by first segment and esp_app_desc_t.
for image in (app,(d/'bootloader.bin').read_bytes()):
    assert image[0]==0xe9 and image[23]==1
    assert struct.unpack_from('<HxHH',image,12)==(23,100,199), 'C5 target or revisions'
    assert hashlib.sha256(image[:-32]).digest()==image[-32:], 'internal validation hash'
version=re.search(r'set\(PROJECT_VER "([^"]+)"\)',(root/'CMakeLists.txt').read_text()).group(1)
assert struct.unpack_from('<I',app,32)[0]==0xabcd5432
assert app[48:80].rstrip(b'\0')==version.encode() and app[80:112].rstrip(b'\0')==b'blackmi'
assert version.encode() in page and page+b'\0' in app
assert len(page)<=30000 and len(app)<=1500000
print('Verified ESP32-C5',version,'layout, partition sizes, embedded page and SHA-256')
print('app',len(app),'page',len(page),'full',len(full))
