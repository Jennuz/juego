# Convierte tomas de la base de movimientos de Carnegie Mellon en assets/motion/moves.json.
# Necesita numpy, h5py, mujoco y dm_control, y el archivo cmu.h5 (cmu_2020) de dm_control al lado.
# Uso: python tools/make-moves.py cmu.h5
import os, sys, h5py, mujoco, dm_control, numpy as np, xml.etree.ElementTree as ET
F=h5py.File(sys.argv[1],'r')
X=os.path.join(os.path.dirname(dm_control.__file__),'locomotion/walkers/assets/humanoid_CMU_V2020.xml')
B=[];PAR=[]
def walk(e,p):
    for b in e.findall('body'):
        B.append((b.get('name'),np.array([float(x) for x in (b.get('pos')or'0 0 0').split()]),np.array([float(x) for x in (b.get('quat')or'1 0 0 0').split()])));PAR.append(p);walk(b,len(B)-1)
walk(ET.parse(X).getroot().find('worldbody'),-1)
IDX={b[0]:i for i,b in enumerate(B)}
def clip(k):
    w=F[k]['walkers/walker_0'];a=F[k].attrs
    P=w['body_positions'][:].T.reshape(-1,31,3);Q=w['body_quaternions'][:].T.reshape(-1,31,4)
    return a['dt'],w['position'][:].T,P,Q

M=mujoco.MjModel.from_xml_path(X);DD=mujoco.MjData(M)
N=[M.body(i).name for i in range(1,M.nbody)];I={n:i for i,n in enumerate(N)}
def qm(a,b):
    aw,ax,ay,az=np.moveaxis(a,-1,0);bw,bx,by,bz=np.moveaxis(b,-1,0)
    return np.stack([aw*bw-ax*bx-ay*by-az*bz,aw*bx+ax*bw+ay*bz-az*by,aw*by-ax*bz+ay*bw+az*bx,aw*bz+ax*by-ay*bx+az*bw],-1)
def qc(a): return a*np.array([1,-1,-1,-1.])
def qv(q,v):
    v=np.broadcast_to(v,q.shape[:-1]+(3,));p=np.concatenate([np.zeros(v.shape[:-1]+(1,)),v],-1);return qm(qm(q,p),qc(q))[...,1:]
C=np.array([np.cos(np.pi/4),-np.sin(np.pi/4),0,0])
mujoco.mj_kinematics(M,DD);DD.qpos[:]=0;mujoco.mj_kinematics(M,DD)
REST=DD.xquat[1:].copy();RP=DD.xpos[1:].copy()
def load(k):
    """posiciones y giros (respecto al reposo) en marco x=izquierda y=arriba z=frente"""
    g=F[k]['walkers/walker_0'];J=g['joints'][:].T;n=len(J);xp=np.zeros((n,31,3));xq=np.zeros((n,31,4))
    for i in range(n):
        DD.qpos[:]=J[i];mujoco.mj_kinematics(M,DD);xp[i]=DD.xpos[1:];xq[i]=DD.xquat[1:]
    r=qm(np.broadcast_to(C,(n,4)),g['quaternion'][:].T);rt=qv(np.broadcast_to(C,(n,4)),g['position'][:].T)
    R=np.repeat(r[:,None],31,1)
    return F[k].attrs['dt'],rt[:,None]+qv(R,xp),qm(qm(R,xq),qc(np.broadcast_to(REST,(n,31,4))))

import json
MAP={'hips':'root','spine':'upperback','chest':'thorax','neck':'lowerneck','head':'head'}
for s,o in (('L','l'),('R','r')):
    MAP.update({'arm'+s:o+'humerus','fore'+s:o+'radius','hand'+s:o+'hand','leg'+s:o+'femur','shin'+s:o+'tibia','foot'+s:o+'foot'})
BONES=['hips','spine','chest','neck','head','armL','foreL','handL','armR','foreR','handR','legL','shinL','footL','legR','shinR','footR']
PA={'spine':'hips','chest':'spine','neck':'chest','head':'neck'}
for s in 'LR': PA.update({'arm'+s:'chest','fore'+s:'arm'+s,'hand'+s:'fore'+s,'leg'+s:'hips','shin'+s:'leg'+s,'foot'+s:'shin'+s})
def between(a,b):
    a=a/np.linalg.norm(a);b=b/np.linalg.norm(b);q=np.array([1+a@b,*np.cross(a,b)]);return q/np.linalg.norm(q)
down=np.array([0,-1.,0]);A={b:np.array([1.,0,0,0]) for b in BONES}
for s,o in (('L','l'),('R','r')):
    for b,x,y in (('arm','humerus','radius'),('fore','radius','hand'),('hand','hand','fingers'),('leg','femur','tibia'),('shin','tibia','foot')):
        A[b+s]=between(down,RP[I[o+y]]-RP[I[o+x]])
def yaw(a): return np.array([np.cos(a/2),0,np.sin(a/2),0])
def world(k,i0,i1,head=None):
    """giros de mundo de nuestros huesos; head: 'viaje', 'frente'"""
    d,P,D=load(k);P=P[i0:i1+1].copy();D=D[i0:i1+1]
    if head=='final': v=qv(D[-1,0],np.array([0,0,1.]))[[0,2]]
    elif head=='viaje': v=(P[-1,0]-P[0,0])[[0,2]]
    else: v=qv(D[:,0],np.array([0,0,1.]))[:,[0,2]].mean(0) if head=='frente' else qv(D[0,0],np.array([0,0,1.]))[[0,2]]
    h=yaw(-np.arctan2(v[0],v[1]));n=len(P)
    H=np.broadcast_to(h,D.shape);P=qv(H[...,:],P);D=qm(H,D)
    W={b:qm(D[:,I[MAP[b]]],np.broadcast_to(A[b],(n,4))) for b in BONES}
    return d,P,W
# el pie: plano cuando pisa al caminar
def calib():
    d,P,W=world('CMU_016_15',20,110,'viaje')
    for s,o in (('L','l'),('R','r')):
        t=P[:,I[o+'toes']];a=P[:,I[o+'foot']];sp=np.linalg.norm(np.gradient(t,d,axis=0),axis=1)+np.linalg.norm(np.gradient(a,d,axis=0),axis=1)
        st=np.argsort(sp)[:12];q=W['foot'+s][st];q=q*np.sign(q@q[0])[:,None];m=q.mean(0);m/=np.linalg.norm(m)
        out=yaw((1 if s=='L' else -1)*np.radians(7));A['foot'+s]=qm(qc(m),out)
calib()
def local(W): return {b:(qm(qc(W[PA[b]]),W[b]) if b in PA else W[b]) for b in BONES}
def sl(a,b,u):
    u=np.asarray(u)[...,None];c=(a*b).sum(-1,keepdims=True);b=np.where(c<0,-b,b);c=np.clip(abs(c),0,1);t=np.arccos(c);s=np.sin(t)
    r=np.where(s<1e-5,a+(b-a)*u,(np.sin((1-u)*t)*a+np.sin(u*t)*b)/np.where(s<1e-5,1,s));return r/np.linalg.norm(r,axis=-1,keepdims=True)
def at(q,t):
    i=np.clip(np.floor(t).astype(int),0,len(q)-2);return sl(q[i],q[i+1],t-i)
LEG=np.linalg.norm(RP[I['ltibia']]-RP[I['lfemur']])+np.linalg.norm(RP[I['lfoot']]-RP[I['ltibia']])
def mirror(L):
    f=lambda b:b[:-1]+{'L':'R','R':'L'}[b[-1]] if b[-1] in 'LR' else b
    return {f(b):q*np.array([1,1,-1,-1.]) for b,q in L.items()}
def lowest(P): return np.minimum.reduce([P[:,I[x],1] for x in('lfoot','ltoes','rfoot','rtoes')])
def loop(k,head='viaje',n=32,i0=0,i1=10**6,half=False,axis=2):
    d,P,W=world(k,i0,i1,head);f=P[:,I['lfoot'],axis]-P[:,0,axis];g=P[:,I['rfoot'],axis]-P[:,0,axis]
    pk=lambda y:[i for i in range(1,len(y)-1) if y[i]>=y[i-1] and y[i]>y[i+1] and y[i]>y.min()+.75*(y.max()-y.min())]
    def ref(y,i): a,b,c=y[i-1],y[i],y[i+1];return i+.5*(a-c)/(a-2*b+c)
    l,r=pk(f),pk(g);L=local(W);low=lowest(P);gr=np.percentile(low,8);air=np.maximum(0,low-gr)
    if not half:
        a=ref(f,l[len(l)//2-1]);b=ref(f,l[len(l)//2]);t=a+(b-a)*np.arange(n)/n;u=np.arange(n)/n
        out={}
        for b_,q in L.items():
            s=at(q,t);e0=at(q,np.array([a]))[0];e1=at(q,np.array([b]))[0]
            fix=qm(qc(e1),e0);fix=fix*np.sign(fix[0] or 1);idq=np.broadcast_to([1.,0,0,0],(n,4))
            # reparte el error de cierre, centrado
            out[b_]=qm(s,sl(idq,np.broadcast_to(fix,(n,4)),u-.5)) if b_ else s
        ai=np.interp(t,np.arange(len(air)),air);dist=np.linalg.norm([np.interp(b,np.arange(len(P)),P[:,0,c])-np.interp(a,np.arange(len(P)),P[:,0,c]) for c in(0,2)])
    else:
        a=ref(f,l[0]);b=ref(g,[x for x in r if x>a][0]);m=n//2;t=a+(b-a)*np.arange(m)/m;u=np.arange(m)/m;M2=mirror(L);out={}
        for b_ in BONES:
            s=at(L[b_],t);e1=at(L[b_],np.array([b]))[0];e0=at(M2[b_],np.array([a]))[0]
            fix=qm(qc(e1),e0);fix=fix*np.sign(fix[0] or 1)
            out[b_]=qm(s,sl(np.broadcast_to([1.,0,0,0],(m,4)),np.broadcast_to(fix,(m,4)),u-.5))
        o2=mirror(out);out={b_:np.concatenate([out[b_],o2[b_]]) for b_ in BONES}
        ai=np.interp(t,np.arange(len(air)),air);ai=np.concatenate([ai,ai]);dist=2*np.linalg.norm([np.interp(b,np.arange(len(P)),P[:,0,c])-np.interp(a,np.arange(len(P)),P[:,0,c]) for c in(0,2)])
    print(k,'picos',l,r,'cuadros',round(b-a,1),'periodo',round((b-a)*d*(2 if half else 1),2),'zancada',round(dist,2),'vuelo',ai.max().round(3))
    return out,dict(stride=dist/LEG,air=ai/LEG)
def shot(k,i0,i1,fps=30,head=None):
    d,P,W=world(k,i0,i1,head);L=local(W);t=np.arange(0,(len(P)-1)*d,1/fps)/d
    # suelo: lo mas bajo de todo el cuerpo
    return {b:at(q,t) for b,q in L.items()},dict(h=np.interp(t,np.arange(len(P)),P[:,0,1]-lowest(P).min())/LEG,fps=fps)
def pack(o,ex):
    n=len(o['hips']);a=np.stack([o[b] for b in BONES],1) # n,17,4
    for b in range(17):
        for i in range(1,n):
            if a[i,b]@a[i-1,b]<0: a[i,b]*=-1
    import base64
    r={'n':n,'q':base64.b64encode(np.round(a*32767).astype('<i2').tobytes()).decode()}
    for k,v in ex.items(): r[k]=[round(float(x),4) for x in v] if np.ndim(v) else round(float(v),4)
    return r

OUT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../assets/motion/moves.json')
out={}
out['walk']=pack(*loop('CMU_016_15',half=True))
out['jog']=pack(*loop('CMU_016_35',half=True))
out['run']=pack(*loop('CMU_009_02',half=True))
out['sprint']=pack(*loop('CMU_127_08',half=True))
out['side']=pack(*loop('CMU_078_29','frente',i0=0,i1=44,axis=0))
out['idle']=pack(*shot('CMU_077_02',100,330,fps=10,head='frente'))
out['tumble']=pack(*shot('CMU_127_23',14,74))
# Levantarse: de boca abajo y de costado
out['rise']=pack(*shot('CMU_139_16',50,118,fps=20,head='final'))
out['sideup']=pack(*shot('CMU_139_18',45,148,fps=20,head='final'))
o,e=shot('CMU_016_03',34,76);print('salto',np.argmax(e['h']),[round(x,2) for x in e['h']]);out['jump']=pack(o,e)
st=shot('CMU_077_02',100,330)[1]['h'].mean()
print('tumble',[round(x,2) for x in shot('CMU_127_23',14,74)[1]['h']],'de pie',st)
json.dump({'bones':BONES,'stand':round(float(st),4),'clips':out},open(OUT,'w'),separators=(',',':'))
print(os.path.getsize(OUT),{k:v['n'] for k,v in out.items()})
