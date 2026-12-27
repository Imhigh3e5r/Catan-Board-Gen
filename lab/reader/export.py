import numpy as np, base64, json
w=np.fromfile('w.bin',np.float32); L=[(12,51),(24,301),(32,217),(48,513),(11,49)]; at=0; s=[]; b=[]
for n,k in L:
    for i in range(n):
        v=w[at:at+k]; at+=k; q=float(np.abs(v).max()/127+1e-9); s.append([k,float(f'{q:.4g}')]); b.append(np.clip(np.round(v/q)+128,0,255).astype(np.uint8))
assert at==len(w); json.dump({'s':s,'w':base64.b64encode(np.concatenate(b).tobytes()).decode()},open('../../src/reader.json','w'),separators=(',',':'))
