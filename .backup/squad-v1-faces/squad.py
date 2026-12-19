"""BallHead collectible figures. Run in Blender with PROJECT set to the repo."""
import bpy, os, math, random
from math import pi,sin,cos,sqrt
from mathutils import Vector,Matrix
from mathutils.bvhtree import BVHTree
out=os.path.join(PROJECT,'public','squad')
os.makedirs(out,exist_ok=True)
studio=bpy.data.scenes.new("BallHead • Squad")
bpy.context.window.scene=studio
ink='181328'
white='fffaf3'
gold='ffce20'
teams=[
 ('ffac69','db6a46','391e24','6b3521','0875ff','04238a','39eaff'),
 ('a65132','702327','251624','ffb127','ff3824','9c1126','ffba22'),
 ('ffd197','ce7254','4a1a24','a02c25','12bfa8','063445','aaff29'),
 ('db7945','973827','1a1737','502197','8333ff','351462','ff57ed'),
 ('ffb475','cf6850','ad461b','ff9b24','ff6b09','3a1931','ffe85a'),
 ('794030','54212b','19142b','473041','00bfdc','172362','fbf6ff'),
 ('ffbe86','d65f44','181938','2a4875','fa2677','5d174c','00ffee'),
 ('b65b34','83301e','652139','f21e38','93ed18','11332d','fbff66'),
 ('d9814b','8d3e2a','3a2540','f6efde','282342','131222','ffbe16')]
def linear(h):
 return tuple(((int(h[i:i+2],16)/255+.055)/1.055)**2.4 for i in (0,2,4))+(1,)
def begin():
 global verts,faces,colors
 verts=[]; faces=[]; colors=[]
def rings(color,rows,closed=True):
 n=len(rows[0]); start=len(verts)
 for j,row in enumerate(rows):
  for i,(x,y,z) in enumerate(row):
   verts.append((x,-z,y)); colors.append(linear(color))
   if j and (closed or i<n-1):
    a=start+(j-1)*n+i; b=start+(j-1)*n+(i+1)%n
    faces.append((a,a+n,b+n,b))
def orb(c,p,r,angle=0,n=16,k=10,shape=1):
 rot=Matrix.Rotation(angle,3,'Z')
 def f(x):return math.copysign(abs(x)**shape,x)
 def point(a,t):
  return Vector(p)+rot@Vector((r[0]*f(cos(a)*cos(t)),r[1]*f(sin(t)),r[2]*f(sin(a)*cos(t))))
 rings(c,[[point(2*pi*i/n,pi*(j/k-.5)) for i in range(n)]for j in range(k+1)])
def tube(c,pts,rads,n=10,flat=1):
 rows=[]; pts=list(map(Vector,pts))
 for j,p in enumerate(pts):
  d=(pts[min(j+1,len(pts)-1)]-pts[max(j-1,0)]).normalized()
  v=d.cross(Vector((0,0,1)) if abs(d.z)<.98 else Vector((1,0,0))).normalized()
  w=v.cross(d)
  rows.append([p+(v*cos(i*2*pi/n)+w*sin(i*2*pi/n)*flat)*rads[j] for i in range(n)])
 rings(c,rows)
def band(c,y,h,x,z):
 rings(c,[[(x*cos(i*pi/20),y+a,z*sin(i*pi/20)) for i in range(40)]for a in [-h,h]])
def finish(name,keys=()):
 mesh=bpy.data.meshes.new(name)
 mesh.from_pydata(verts,[],faces); mesh.update()
 col=mesh.color_attributes.new(name="Kit",type='FLOAT_COLOR',domain='POINT')
 col.data.foreach_set("color",[v for c in colors for v in c])
 mesh.polygons.foreach_set("use_smooth",[True]*len(faces))
 obj=bpy.data.objects.new(name,mesh); studio.collection.objects.link(obj)
 obj.parent=root; obj.select_set(True)
 # Expressions are shape keys (glTF morph targets) over identical topology.
 if keys:
  obj.shape_key_add(name='Basis',from_mix=False)
  for key,co in keys:
   assert len(co)==len(verts),key
   sk=obj.shape_key_add(name=key,from_mix=False)
   sk.data.foreach_set('co',[v for c in co for v in c])
# Expressions. brow: lift, tilt (outer end up), arch, pinch toward the nose.
# mouth: centre x, half width, y, corner curve, tilt, opening, upper share, teeth, tongue, squareness.
FACES=[
 ('Basis',(0,0,0,0),(.023,.245,1.735,.1,.034,.07,.35,.45,.0,.7)),
 ('Happy',(.075,-.01,.045,0),(0,.3,1.725,.125,0,.2,.14,.26,.3,.75)),
 ('Angry',(-.085,.15,-.01,.05),(0,.235,1.735,-.045,0,.105,.5,.78,.06,.32)),
 ('Sad',(.025,-.21,-.02,.04),(0,.2,1.75,-.09,0,.032,.5,.12,.0,.7)),
 ('Focus',(-.065,.07,-.01,.03),(.02,.17,1.75,-.02,.02,.022,.5,.25,.0,.6))]
BROW=[(.092,2.315,.874),(.158,2.332,.89),(.36,2.43,.838),(.56,2.481,.703),(.68,2.427,.604)]
def face(hair,brow,mth,surf):
 lift,tilt,arch,pinch=brow
 for s in [-1,1]:
  pts=[]
  for x,y,z in BROW:
   u=(x-.092)/.588
   nx,ny=x-pinch*(1-u),y+lift+tilt*(u-.45)+arch*sin(pi*u)
   pts.append((s*nx,ny,surf(s*nx,ny)+max(.02,z-surf(s*x,y))))
  tube(hair,pts,[.02,.069,.089,.069,.003],12,.8)
 cx,w,ym,curve,tilt,op,up,teeth,tg,box=mth
 us=[-1+2*i/20 for i in range(21)]
 def row(f,lip=0):
  r=[]
  for u in us:
   mid=ym+curve*u*u+tilt*u
   h=max(op*(1-u*u)**box,.008)
   a,b=mid+h*up,mid-h*(1-up)
   x,y=cx+w*u,a+(b-a)*f+lip*.03*(1-.6*u*u)
   r.append((x,y,surf(x,y)+.014))
  return r
 for c,f0,f1 in [(white,0,teeth),('4a1222',teeth,1-tg),('e2606e',1-tg,1)]:
  rings(c,[row(f0),row(f1)],False)
 rings(ink,[row(0,1),row(0)],False)
 rings(ink,[row(1),row(1,-1)],False)
def build(i):
 skin,blush,hair,tip,kit,dark,accent=teams[i]
 random.seed(i)
 begin()
 # Oversized cheeks, ears, and a tapered jaw
 orb(skin,(0,2.17,0),(.92,.89,.85),0,40,24,.9)
 for s in [-1,1]:
  orb(skin,(s*.9,2.08,.015),(.185,.234,.14))
  orb(blush,(s*.945,2.09,.115),(.105,.139,.052))
  orb(skin,(s*.928,2.04,.147),(.068,.082,.038))
  # layered eyes, glossy catchlights and brows
  x=s*.357
  orb(ink,(x,2.137,.767),(.227,.281,.101),-s*.13,24,16)
  orb(white,(x,2.12,.78),(.218,.264,.108),-s*.13,24,16)
  orb('512330',(x+.049,2.123,.857),(.142,.212,.067),0,22,14)
  orb('161425',(x+.051,2.14,.873),(.122,.184,.068),0,22,14)
  orb('ffffff',(x+.019,2.226,.934),(.046,.055,.021))
  orb('ffffff',(x+.10,2.076,.937),(.021,.025,.012))
  for a in range(2):
   orb(blush,(s*(.51+a*.059),1.918,.693-a*.042),(.022,.049,.025),-.44,10,6)
 orb(skin,(.018,1.965,.845),(.118,.088,.098))
 # Undercut, cloth headband, individual locks
 orb(hair,(0,2.51,-.17),(.98,.789,.88),0,32,18)
 for s in [-1,1]:
  orb(hair,(s*.833,2.434,.231),(.118,.324,.184),s*-.19)
 band(dark,2.61,.119,.982,.858)
 band(kit,2.633,.094,.99,.87)
 band(accent,2.573,.017,.993,.876)
 if i in [0,2,6]:
  for k in range(10):
   x=-.92+k*.196
   y=2.78+.22*(1-x*x)
   z=.23+.3*(1-x*x)
   h=[.18,.36,.23,.4,.29][k%5]
   tube(hair if k%3 else tip,[(x*.82,y-.34,z-.16),(x*.96,y-.09,z),(x-.095,y+.08,z+.02),(x-.30,y+h,z-.05)],[.04,.331,.24,.005],16)
  for x,y,z,l in [(-.7,2.99,.59,.28),(-.31,3.14,.73,.44),(.16,3.19,.74,.56),(.59,3.09,.6,.47),(.88,2.95,.43,.33)]:
   tube(hair if i!=2 else tip,[(x-.19,y-.22,z-.26),(x-.05,y,z-.1),(x+.13,y-.065,z+.02),(x+.08,y-l+.085,z+.144),(x-.035,y-l,z+.15)],[.115,.241,.231,.093,.003],16)
  if i:
   for s in [-1,1]:orb(tip,(s*.746,3.05,-.32),(.43,.432,.43))
 elif i in [1,5]:
  for j in range(3):
   num=13-j*4
   for k in range(num):
    a=k*2*pi/num+j*.33
    r=.259+random.random()*.06
    orb(tip if i==1 else hair,((.764-j*.242)*cos(a),2.91+j*.205+random.random()*.092,(.654-j*.209)*sin(a)),(r,r,r))
 else:
  for k in range(7):
   z=(k-3)*.26
   y=3.12-.4*z*z
   tube(tip,[(0,y-.43,z),(0,y-.037,z),(0,y+.22,z-.12),(0,y+.42,z-.33)],[.19,.34,.216,.004],14)
 if i in [3,7,8]:
  for s in [-1,1]:
   orb(gold,(s*.96,1.918,.099),(.065,.07,.065))
   tube(hair,[(s*.861,2.09,.28),(s*.74,1.81,.38),(s*.49,1.56,.51),(0,1.452,.58)],[.04,.084,.132,.171])
 bvh=BVHTree.FromPolygons(verts,faces)
 def surf(x,y):
  hit=bvh.ray_cast(Vector((x,-5,y)),Vector((0,1,0)))[0]
  return -hit.y if hit else .6
 finish('Head')
 shapes=[]
 for name,brow,mth in FACES:
  begin(); face(hair,brow,mth,surf); shapes.append((name,verts[:]))
 begin(); face(hair,*FACES[0][1:],surf)
 finish('Face',shapes[1:])
 begin()
 orb(dark,(0,.61,0),(.493,.237,.356),shape=.69)
 orb(kit,(0,1,0),(.504,.51,.377),shape=.8)
 band(dark,.734,.048,.484,.364)
 band(accent,.78,.019,.488,.373)
 for s in [-1,1]:
  tube(white,[(s*.44,1.27,.208),(s*.291,1.212,.333),(0,1.10,.381)],[.035,.048,.047])
  tube(accent,[(s*.45,1.189,.208),(s*.291,1.13,.353),(0,1.018,.386)],[.015,.021,.021])
 orb(white,(.217,.961,.365),(.074,.084,.023))
 orb(accent,(.217,.972,.386),(.052,.056,.014))
 finish('Shirt')
 for s,side in [(-1,'L'),(1,'R')]:
  begin()
  orb(kit,(s*.505,1.129,0),(.192,.242,.224),s*.55)
  orb(white,(s*.574,1.037,0),(.188,.08,.217),s*.55)
  orb(skin,(s*.626,.937,.041),(.135,.203,.139),s*.45)
  orb(accent,(s*.664,.84,.108),(.151,.093,.159),s*.23)
  orb(skin,(s*.7,.762,.175),(.178,.173,.179))
  orb(skin,(s*.598,.812,.305),(.086,.083,.085))
  finish('Arm'+side)
  begin()
  x=.285*s
  orb(white,(x,.384,0),(.153,.253,.151),shape=.68)
  orb(kit,(x,.411,0),(.157,.038,.16))
  orb(dark,(x,.585,0),(.214,.14,.251),shape=.7)
  orb(ink,(x,.193,.12),(.227,.158,.381),shape=.7)
  orb(kit,(x,.199,.238),(.225,.121,.281),shape=.72)
  orb(white,(x,.105,.122),(.231,.068,.385),shape=.62)
  for a in range(3):
   orb(white,(x,.332-a*.013,.116+a*.073),(.124,.024,.024))
  for a in [-1,1]:
   for b in [0,.32]:orb(dark,(x+a*.145,.047,b),(.052,.042,.067))
  finish('Boot'+side)
for i in range(len(teams)):
 for ob in bpy.context.selected_objects:ob.select_set(False)
 root=bpy.data.objects.new('Striker'+str(i),None);studio.collection.objects.link(root);root.select_set(True)
 build(i)
 bpy.ops.export_scene.gltf(filepath=os.path.join(out,str(i)+'.glb'),use_selection=True,use_active_scene=True,export_all_vertex_colors=True)
 root.location=((i%3-1)*3.4, -(i//3)*4,0)
print('Squad exported',len(studio.objects))
# Give the native Blender file the same vertex-painted colors as the game.
mat=bpy.data.materials.new("BallHead • Painted vinyl")
mat.use_nodes=True
tree=mat.node_tree
shader=next(n for n in tree.nodes if n.type=='BSDF_PRINCIPLED')
attr=tree.nodes.new("ShaderNodeVertexColor")
attr.layer_name="Kit"
attr.location=(-440,240)
tree.links.new(attr.outputs[0],shader.inputs[0])
for obj in studio.objects:
 if obj.data:obj.data.materials.append(mat)
bpy.data.libraries.write(os.path.join(PROJECT,'art','Squad.blend'),{studio},fake_user=True,compress=True)

