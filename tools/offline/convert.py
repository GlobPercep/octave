# Marian (Firefox Translations) int8 model -> two small ONNX graphs that share one embedding file.
import os, numpy as np, onnx
from onnx import helper as h, TensorProto as T, numpy_helper as nh
import marian
def convert(src, out):
    m=marian.load(src); os.makedirs(out,exist_ok=True)
    tied='Wemb' in m; E=m['Wemb'] if tied else m['encoder_Wemb']; D=m['Wemb'] if tied else m['decoder_Wemb']
    d=E[0].shape[1]; heads=8; dk=d//heads
    L_enc=len({k.split('_')[1] for k in m if k.startswith('encoder_l') and '_self_Wq' in k}); L_dec=len({k.split('_')[1] for k in m if k.startswith('decoder_l') and '_rnn_W' in k})
    class G:
        def __init__(s): s.n=[]; s.i={}; s.c=0
        def init(s,name,a): s.i.setdefault(name, nh.from_array(np.ascontiguousarray(a),name)); return name
        def op(s,t,inp,n=1,domain='',**a):
            s.c+=1; o=[f't{s.c}_{j}' for j in range(n)]; s.n.append(h.make_node(t,inp,o,domain=domain,**a)); return o[0] if n==1 else o
        def lin(s,x,w,b):
            W,q=m[w]; inp=[x,s.init(w,W),s.init(w+'_s',np.float32(1/q)),s.init('zp',np.int8(0))]
            if b: inp.append(s.init(b,m[b].reshape(-1)))
            return s.op('DynamicQuantizeMatMul',inp,domain='com.microsoft')
        def ln(s,x,p): return s.op('LayerNormalization',[x,s.init(p+'_scale',m[p+'_scale'].reshape(-1)),s.init(p+'_bias',m[p+'_bias'].reshape(-1))],axis=-1,epsilon=1e-6)
        def split(s,x): return s.op('Transpose',[s.op('Reshape',[x,s.init('heads',np.int64([0,-1,heads,dk]))])],perm=[0,2,1,3])
        def att(s,q,k,v):
            a=s.op('MatMul',[q,s.op('Transpose',[k],perm=[0,1,3,2])]); a=s.op('Softmax',[s.op('Mul',[a,s.init('sk',np.float32(dk**-0.5))])],axis=-1)
            return s.op('Reshape',[s.op('Transpose',[s.op('MatMul',[a,v])],perm=[0,2,1,3]),s.init('join',np.int64([0,-1,d]))])
        def ffn(s,x,p):
            y=s.op('Relu',[s.lin(x,p+'_W1',p+'_b1')]); return s.ln(s.op('Add',[x,s.lin(y,p+'_W2',p+'_b2')]),p+'_ffn_ln')
        def emb(s,ids,name,q):
            e=s.op('Cast',[s.op('Gather',[name,ids],axis=1)],to=T.FLOAT) # [d,1?,S]
            return s.op('Mul',[s.op('Transpose',[e],perm=[1,2,0]),s.init(name+'_q',np.float32(d**0.5/q))])
    def ext(name,V,file):
        t=onnx.TensorProto(); t.name=name; t.data_type=T.INT8; t.dims.extend(V); t.data_location=T.EXTERNAL
        for k,v in (('location',file),('offset','0'),('length',str(V[0]*V[1]))): e=t.external_data.add(); e.key=k; e.value=v
        return t
    def save(g,name,ins,outs,emb):
        gr=h.make_graph(g.n,name,ins,outs,list(g.i.values())+[emb]); mo=h.make_model(gr,opset_imports=[h.make_opsetid('',17),h.make_opsetid('com.microsoft',1)]); mo.ir_version=8; open(f'{out}/{name}.onnx','wb').write(mo.SerializeToString())
    f32=lambda n,s:h.make_tensor_value_info(n,T.FLOAT,s); i64=lambda n,s:h.make_tensor_value_info(n,T.INT64,s)
    ef='emb' if tied else 'emb-src'; df='emb' if tied else 'emb-trg'
    E[0].T.tofile(f'{out}/{ef}'); 
    if not tied: D[0].T.tofile(f'{out}/{df}')
    g=G(); x=g.op('Add',[g.emb('ids','Emb',E[1]),'pos'])
    for l in range(1,L_enc+1):
        p=f'encoder_l{l}'; q,k,v=[g.split(g.lin(x,f'{p}_self_W{c}',f'{p}_self_b{c}')) for c in 'qkv']
        x=g.ln(g.op('Add',[x,g.lin(g.att(q,k,v),p+'_self_Wo',p+'_self_bo')]),p+'_self_Wo_ln'); x=g.ffn(x,p+'_ffn')
    ks=[]
    for l in range(1,L_dec+1):
        p=f'decoder_l{l}_context'
        for c in 'kv': o=g.split(g.lin(x,f'{p}_W{c}',f'{p}_b{c}')); g.n.append(h.make_node('Identity',[o],[f'{c}{l}'])); ks.append(f32(f'{c}{l}',[1,heads,'S',dk]))
    save(g,'enc',[i64('ids',[1,'S']),f32('pos',[1,'S',d])],ks,ext('Emb',(d,E[0].shape[0]),ef))
    g=G(); x=g.op('Add',[g.op('Mul',[g.emb('id','Emb',D[1]),'on']),'pos'])
    for l in range(1,L_dec+1):
        p=f'decoder_l{l}'; f=g.op('Sigmoid',[g.lin(x,p+'_rnn_Wf',p+'_rnn_bf')]); w=g.lin(x,p+'_rnn_W',None)
        c=g.op('Add',[g.op('Mul',[f,f'c{l}']),g.op('Mul',[g.op('Sub',[g.init('one',np.float32(1)),f]),w])]); g.n.append(h.make_node('Identity',[c],[f'n{l}']))
        x=g.ln(g.op('Add',[x,g.op('Relu',[c])]),p+'_rnn_ffn_ln')
        y=g.att(g.split(g.lin(x,p+'_context_Wq',p+'_context_bq')),f'k{l}',f'v{l}'); x=g.ln(g.op('Add',[x,g.lin(y,p+'_context_Wo',p+'_context_bo')]),p+'_context_Wo_ln'); x=g.ffn(x,p+'_ffn')
    b=m['decoder_ff_logit_out_b'].reshape(-1).copy(); b[1]=-1e9 # never the unknown word
    z=g.op('DynamicQuantizeMatMul',[x,'Emb',g.init('es',np.float32(1/D[1])),g.init('zp',np.int8(0)),g.init('lb',b)],domain='com.microsoft')
    g.n.append(h.make_node('ArgMax',[z],['next'],axis=-1,keepdims=0))
    save(g,'dec',[i64('id',[1,1]),f32('on',[1]),f32('pos',[1,1,d])]+[f32(f'c{l}',[1,1,d]) for l in range(1,L_dec+1)]+[f32(f'{c}{l}',[1,heads,'S',dk]) for l in range(1,L_dec+1) for c in 'kv'],[i64('next',[1,1])]+[f32(f'n{l}',[1,1,d]) for l in range(1,L_dec+1)],ext('Emb',(d,D[0].shape[0]),df))
    return dict(d=d,layers=L_dec,tied=tied)
