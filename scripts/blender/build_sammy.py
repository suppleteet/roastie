"""Sammy Schmooz first-pass asset. Blender 5.0, no external Python packages.
Run Blender --background --python scripts/blender/build_sammy.py
All generated output stays in this asset's dedicated directories.
"""
import bpy
import bmesh
import math
import json
import random
from pathlib import Path
from mathutils import Vector
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / 'assets' / 'sammy'
PUBLIC = ROOT / 'public' / 'puppets' / 'sammy'
for folder in (SOURCE, PUBLIC, SOURCE / 'textures', SOURCE / 'renders'):
    folder.mkdir(parents=True, exist_ok=True)
random.seed(78)
rng = np.random.default_rng(78)
# Factory scene only: never operates on an owner's open Blender document.
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.scene.unit_settings.system = 'METRIC'
objects = []

def image(name, pixels, noncolor=False):
    h, w, _ = pixels.shape
    im = bpy.data.images.new(name, width=w, height=h, alpha=True)
    if noncolor:
        im.colorspace_settings.name = 'Non-Color'
    im.pixels.foreach_set(pixels.astype(np.float32).ravel())
    im.filepath_raw = str(SOURCE / 'textures' / (name + '.png'))
    im.file_format = 'PNG'
    im.save()
    im.pack()
    return im

def fabric(name, base, strength, weave=False):
    n = 512
    y, x = np.mgrid[0:n, 0:n].astype(np.float32)
    # Periodic, multiscale microheight. This is authored fabric relief, not a
    # claim of high-poly sculpt baking. glTF carries an actual tangent normal map.
    height = np.zeros((n, n), dtype=np.float32)
    freq = np.fft.fftfreq(n)
    radius = freq[:,None]**2+freq[None,:]**2
    for blur, amp in ((.018,.06),(.065,.10),(.24,.15)):
        layer=np.fft.ifft2(np.fft.fft2(rng.normal(0,1,(n,n)))*np.exp(-radius/(blur*blur))).real
        height += layer.astype(np.float32)/max(layer.std(),.001)*amp
    if weave:
        height += .18 * np.sin(x * math.tau / 8) * np.sin(y * math.tau / 8)
        height += .12 * np.sin((x + y * np.sign(np.sin(x*math.tau/128))) * math.tau/15)
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * strength
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * strength
    normals = np.stack((-dx, -dy, np.ones_like(dx)), axis=-1)
    normals /= np.linalg.norm(normals, axis=-1, keepdims=True)
    rgba = np.ones((n, n, 4), dtype=np.float32)
    rgba[:, :, :3] = normals * .5 + .5
    normal = image(name + '_normal', rgba.copy(), True)
    value = np.clip(1 + height[:, :, None] * .4, .65, 1.3)
    rgba[:, :, :3] = np.clip(np.array(base)[None, None, :] * value, 0, 1)
    return image(name + '_color', rgba), normal

skin_tex, skin_normal = fabric('felt', (.70, .46, .22), 1.1)
suit_tex, suit_normal = fabric('tweed', (.15, .16, .155), 1.35, True)

def material(name, color, roughness=.8, maps=None, metallic=0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.diffuse_color = (*color, 1)
    bs = mat.node_tree.nodes.get('Principled BSDF')
    bs.inputs['Base Color'].default_value = (*color, 1)
    bs.inputs['Roughness'].default_value = roughness
    bs.inputs['Metallic'].default_value = metallic
    if maps:
        for im, target in zip(maps, ('Base Color', 'Normal')):
            node = mat.node_tree.nodes.new('ShaderNodeTexImage')
            node.image = im
            if target == 'Normal':
                normal = mat.node_tree.nodes.new('ShaderNodeNormalMap')
                normal.inputs['Strength'].default_value = .45 if name == 'Felt' else .65
                mat.node_tree.links.new(node.outputs['Color'], normal.inputs['Color'])
                mat.node_tree.links.new(normal.outputs['Normal'], bs.inputs[target])
            else:
                mat.node_tree.links.new(node.outputs['Color'], bs.inputs[target])
    return mat

skin = material('Felt', (.70, .46, .22), .92, (skin_tex, skin_normal))
suit = material('Tweed', (.15, .16, .155), .96, (suit_tex, suit_normal))
shirt = material('Linen', (.73, .68, .54), .92)
black = material('Bakelite_and_shoes', (.014, .017, .017), .28)
white = material('Eye_ivory', (.84, .80, .66), .3)
mouthmat = material('Mouth_velvet', (.022, .005, .008), 1)
tonguemat = material('Tongue_felt', (.24, .032, .046), .96)
iris = material('Iris', (.055, .042, .022), .42)
hair_base = material('Brow_felt', (.14,.145,.135), .98)

# A tile of copper square motifs for the separate tie.
n = 512
y, x = np.mgrid[0:n, 0:n]
tie_pixels = np.ones((n, n, 4), dtype=np.float32)
tie_pixels[:, :, :3] = (.035, .045, .048)
gx, gy = (x + (y//64 % 2)*32) % 64, y % 64
edge = (np.maximum(np.abs(gx-32), np.abs(gy-32)) > 10) & (np.maximum(np.abs(gx-32), np.abs(gy-32)) < 14)
tie_pixels[edge, :3] = (.48, .24, .09)
tie_tex = image('tie_motifs', tie_pixels)
tie = material('Vintage_tie', (.035, .045, .048), .76)
node = tie.node_tree.nodes.new('ShaderNodeTexImage')
node.image = tie_tex
tie.node_tree.links.new(node.outputs['Color'], tie.node_tree.nodes.get('Principled BSDF').inputs['Base Color'])

# Strand texture: antialiased curved fibers over genuinely transparent pixels.
w, h = 256, 512
yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
alpha = np.zeros((h, w), dtype=np.float32)
for k in range(24):
    root = random.uniform(10, 246)
    tip = root + random.uniform(-90, 90)
    bend = random.uniform(-34, 34)
    t = yy / (h-1)
    curve = root * (1-t) + tip*t + bend*np.sin(t*math.pi)
    width = random.uniform(.8, 1.6) * (1-.65*t)
    end=random.uniform(.58,1)
    strand = np.exp(-((xx-curve)/width)**2) * np.clip((end-t)*12, 0, 1)
    alpha = np.maximum(alpha, strand * random.uniform(.65, 1))
rgba = np.ones((h, w, 4), dtype=np.float32)
rgba[:, :, :3] = np.stack((.20+.20*yy/h, .21+.20*yy/h, .195+.20*yy/h), axis=-1)
rgba[:, :, 3] = alpha
hair_tex = image('silver_fibers_rgba', rgba)
hair = material('Silver_hair_cards', (.4, .4, .38), .88)
bs = hair.node_tree.nodes.get('Principled BSDF')
tex = hair.node_tree.nodes.new('ShaderNodeTexImage')
tex.image = hair_tex
hair.node_tree.links.new(tex.outputs['Color'], bs.inputs['Base Color'])
# Exporter recognizes rounded alpha as MASK in current Blender 5 glTF.
cut = hair.node_tree.nodes.new('ShaderNodeMath')
cut.operation = 'GREATER_THAN'
cut.inputs[1].default_value = .12
hair.node_tree.links.new(tex.outputs['Alpha'], cut.inputs[0])
hair.node_tree.links.new(cut.outputs[0], bs.inputs['Alpha'])
hair.surface_render_method = 'DITHERED'
hair.use_backface_culling = False

def mesh(name, verts, faces, mat, bone='Head', uvs=None):
    data = bpy.data.meshes.new(name)
    data.from_pydata(verts, [], faces)
    data.update()
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    data.materials.append(mat)
    for p in data.polygons:
        p.use_smooth = True
    layer = data.uv_layers.new(name='UVMap')
    for p in data.polygons:
        for li in p.loop_indices:
            vi = data.loops[li].vertex_index
            co = data.vertices[vi].co
            layer.data[li].uv = uvs[vi] if uvs else (co.x*2, co.z*2)
    obj['bind_bone'] = bone
    objects.append(obj)
    return obj

def ellipsoid(name, center, scale, mat, bone='Head', seg=32, rings=16, deform=None):
    verts, uv, faces = [], [], []
    for j in range(rings+1):
        phi = math.pi*j/rings
        for i in range(seg+1):
            a = math.tau*i/seg
            v = Vector((math.sin(phi)*math.cos(a), math.sin(phi)*math.sin(a), math.cos(phi)))
            v = Vector((v.x*scale[0], v.y*scale[1], v.z*scale[2]))
            v += Vector(center)
            if deform:
                v = deform(v)
            verts.append(tuple(v)); uv.append((i/seg*2, j/rings*2))
    for j in range(rings):
        for i in range(seg):
            a = j*(seg+1)+i
            if j == 0:
                faces.append((a, a+seg+1, a+seg+2))
            elif j == rings-1:
                faces.append((a, a+seg+1, a+1))
            else:
                faces.append((a, a+seg+1, a+seg+2, a+1))
    return mesh(name, verts, faces, mat, bone, uv)

def tube(name, points, radii, mat, bone='Head', sides=12, closed=False, flatten=1):
    points = [Vector(p) for p in points]
    vs, uv, fs = [], [], []
    for j, p in enumerate(points):
        tangent = points[(j+1)%len(points)] - points[j-1] if closed else points[min(j+1,len(points)-1)]-points[max(j-1,0)]
        tangent.normalize()
        cross = tangent.cross(Vector((0, 1, 0)))
        if cross.length < .01:
            cross = tangent.cross(Vector((1, 0, 0)))
        cross.normalize(); other = tangent.cross(cross).normalized()
        radius = radii[j] if isinstance(radii, list) else radii
        for i in range(sides):
            a = math.tau*i/sides
            vs.append(tuple(p + radius*(cross*math.cos(a)+other*math.sin(a)*flatten)))
            uv.append((i/sides, j/len(points)*3))
    for j in range(len(points) if closed else len(points)-1):
        for i in range(sides):
            a, b = j*sides+i, j*sides+(i+1)%sides
            c, d = ((j+1)%len(points))*sides+(i+1)%sides, ((j+1)%len(points))*sides+i
            fs.append((a,b,c,d))
    if not closed:
        fs.extend([tuple(reversed(range(sides))), tuple((len(points)-1)*sides+i for i in range(sides))])
    return mesh(name, vs, fs, mat, bone, uv)

def loft(name, profiles, mat, bone='Spine', sides=32, wrinkles=0):
    vs, uv, fs = [], [], []
    for j, (cx,cy,z,rx,ry) in enumerate(profiles):
        for i in range(sides):
            a = math.tau*i/sides
            bump = 1 + wrinkles*math.sin(a*5+j*1.4)*math.sin(j*2.2)
            vs.append((cx+rx*math.cos(a)*bump,cy+ry*math.sin(a)*bump,z))
            uv.append((i/sides*3,j/len(profiles)*3))
    for j in range(len(profiles)-1):
        for i in range(sides):
            a=j*sides+i; b=j*sides+(i+1)%sides
            fs.append((a,b,b+sides,a+sides))
    fs.extend([tuple(reversed(range(sides))),tuple((len(profiles)-1)*sides+i for i in range(sides))])
    return mesh(name,vs,fs,mat,bone,uv)

# These volumes are construction inputs, NOT separate exported skin shells.
# Below, voxel union + QuadriFlow produce one continuous, jaw-weighted head.
def headshape(v):
    if v.y < 0:
        front = max(0, -v.y/.29)
        # Subtle knitted forehead compression ridges in actual geometry.
        if v.z > 2.36:
            v.y -= .006 * math.sin((v.z-2.36)*93) * front**3
        # Soft lower-eye support belongs to the cranium itself, not raised
        # tubes whose ends read like separate horns beside the eyeballs.
        v.y -= .038*math.exp(-((abs(v.x)-.153)/.11)**2-((v.z-2.155)/.06)**2)*front**3
    return v
ellipsoid('Cranium', (0,.025,2.235), (.35,.288,.41), skin, seg=64,rings=48,deform=headshape)
ellipsoid('Neck', (0,.01,1.70), (.145,.14,.20),skin,'Spine')
ellipsoid('Muzzle_volume', (0,-.135,2.025), (.287,.19,.17),skin)
ellipsoid('Chin_volume', (0,-.055,1.925), (.29,.245,.14),skin,seg=40,rings=18)
ellipsoid('Nose_root', (0,-.235,2.18), (.093,.15,.18),skin)
ellipsoid('Tongue', (0,-.177,1.96), (.114,.095,.014),tonguemat,'Jaw',seg=28,rings=12)

# Large drooping, pear-shaped nose; asymmetry is small and deliberate.
loft('Nose', [(0,-.345,2.025,.065,.044),(0,-.395,2.04,.095,.069),(0,-.423,2.075,.113,.105),(-.005,-.414,2.12,.11,.113),(-.005,-.369,2.18,.082,.097),(0,-.313,2.26,.055,.066),(0,-.274,2.33,.042,.040)],skin,'Head',sides=40)
for side,label in ((-1,'R'),(1,'L')):
    ellipsoid('Ear_'+label,(side*.349,.005,2.14),(.084,.074,.132),skin,seg=28,rings=16)
    ellipsoid('Ear_concha_'+label,(side*.365,-.056,2.14),(.044,.018,.074),skin,seg=24,rings=12)
    cx=side*.153
    ellipsoid('Eye_'+label,(cx,-.259,2.267),(.123,.091,.124),white,seg=28,rings=16)
    ellipsoid('Iris_'+label,(cx-side*.018,-.346,2.257),(.044,.012,.047),iris,seg=24,rings=12)
    ellipsoid('Pupil_'+label,(cx-side*.018,-.357,2.259),(.026,.008,.030),black,seg=24,rings=12)
    ellipsoid('Catchlight_'+label,(cx-side*.018-.01,-.365,2.274),(.009,.005,.010),white,seg=12,rings=8)
    # Eyelid patch is a curved quad strip over the upper hemisphere, open below.
    vs=[];fs=[];uv=[]
    for j in range(9):
        phi=.01+(1.61-.01)*j/8
        for i in range(33):
            a=math.tau*i/32
            xx=.127*math.sin(phi)*math.cos(a)
            yy=.096*math.sin(phi)*math.sin(a)
            zz=.128*math.cos(phi)
            vs.append((cx+xx,-.261+yy,2.267+zz+side*xx*.07))
            uv.append((i/32,j/8))
    for j in range(8):
        for i in range(32):
            a=j*33+i; fs.append((a,a+1,a+34,a+33))
    mesh('Upper_lid_'+label,vs,fs,skin,'Lid_'+label,uv)
    # Brows carry a felt foundation and separate alpha sheets.
    browpoints=[(cx+side*(-.12+i*.024),-.29-.012*math.sin(i/10*math.pi),2.405+.024*math.sin(i/10*math.pi)-i*.003) for i in range(11)]
    tube('Brow_foundation_'+label,browpoints,[.006+.024*math.sin(i/10*math.pi) for i in range(11)],hair_base,'Brow_'+label,sides=12)

# Black, oversized squared glasses, kept as a dedicated object collection.
glass_parts=[]
for side,label in ((-1,'R'),(1,'L')):
    cx=side*.166
    points=[]
    for i in range(64):
        a=math.tau*i/64
        # rounded rectangle via a superellipse, with a subtly tilted brow line
        xx=.147*math.copysign(abs(math.cos(a))**.40,math.cos(a))
        zz=.126*math.copysign(abs(math.sin(a))**.40,math.sin(a))
        points.append((cx+xx,-.388,2.275+zz+side*xx*.08))
    glass_parts.append(tube('Glasses_frame_'+label,points,.0145,black,sides=10,closed=True))
    glass_parts.append(tube('Glasses_arm_'+label,[(side*.31,-.38,2.33),(side*.355,-.30,2.345),(side*.366,-.12,2.325),(side*.368,.05,2.26)],.016,black,sides=10))
glass_parts.append(tube('Glasses_bridge',[(-.032,-.386,2.30),(-.018,-.398,2.322),(0,-.401,2.33),(.018,-.398,2.322),(.032,-.386,2.30)],.014,black,sides=10))

# Clothing is visibly separate; no baked tie or glasses on the face/body maps.
loft('Jacket',[(0,.025,1.02,.255,.166),(0,.03,1.06,.291,.185),(0,.03,1.16,.278,.175),(0,.035,1.32,.263,.163),(0,.04,1.47,.284,.156),(0,.045,1.55,.258,.144),(0,.04,1.59,.193,.122)],suit,wrinkles=.035)
ellipsoid('Shirt_front',(0,-.15,1.43),(.108,.063,.228),shirt,'Spine')
loft('Collar_band',[(0,.015,1.59,.156,.15),(0,.015,1.67,.156,.15),(0,.015,1.745,.151,.147)],shirt,'Spine',sides=28)
for s,l in ((-1,'R'),(1,'L')):
    mesh('Lapel_'+l,[(s*.10,-.225,1.62),(s*.246,-.19,1.50),(s*.165,-.239,1.445),(s*.211,-.23,1.405),(s*.059,-.244,1.18)],[(0,1,2),(2,3,4),(0,2,4)],suit,'Spine')
    mesh('Collar_'+l,[(s*.025,-.244,1.665),(s*.093,-.234,1.69),(s*.129,-.249,1.55),(s*.050,-.26,1.58)],[(0,1,2,3)],shirt,'Spine')
    tube('Pocket_welt_'+l,[(s*.13,-.157,1.12),(s*.245,-.113,1.14)],.016,suit,'Spine',sides=8)
    # A-pose shoulders slope about 43 degrees down from horizontal.
    path=[(s*.245,.035,1.525),(s*.31,.027,1.49),(s*.40,.018,1.405),(s*.49,.00,1.32),(s*.56,-.008,1.23),(s*.615,-.02,1.17)]
    tube('Sleeve_'+l,path,[.116,.119,.108,.095,.081,.069],suit,'arm:'+l,sides=24)
    tube('Cuff_'+l,[(s*.60,-.02,1.19),(s*.637,-.027,1.147)],[.066,.064],shirt,'Forearm_'+l,sides=20)
    ellipsoid('Palm_'+l,(s*.686,-.03,1.10),(.078,.036,.086),skin,'Hand_'+l,seg=28,rings=16)
    # Broad, flattened felt digits start inside the palm so their webbing is
    # continuous after the union. No bead-like end caps on cylindrical fingers.
    down=Vector((s*.57,0,-.82)); across=Vector((s*.82,0,.57))
    for finger in range(3):
        start=Vector((s*.686,-.03,1.10))+across*((finger-1)*.044)+down*.056
        length=(.076,.088,.068)[finger]
        end=start+down*length
        tube('Finger_'+l+str(finger),[start,start+down*(length*.55),start+down*(length*.84),end],[.025,.020,.018,.007],skin,'Hand_'+l,sides=16,flatten=.62)
    thumbroot=Vector((s*.653,-.035,1.115))
    tube('Thumb_'+l,[thumbroot,thumbroot+Vector((-s*.050,-.013,-.024)),thumbroot+Vector((-s*.048,-.018,-.059))],[.029,.024,.010],skin,'Hand_'+l,sides=16,flatten=.7)
    loft('Trousers_'+l,[(s*.139,.025,.205,.105,.109),(s*.139,.025,.25,.123,.132),(s*.144,.03,.30,.107,.11),(s*.139,.023,.40,.134,.128),(s*.139,.017,.55,.124,.135),(s*.131,.03,.64,.133,.145),(s*.132,.04,.75,.143,.153),(s*.126,.034,.91,.15,.16),(s*.118,.03,1.075,.153,.162)],suit,'leg:'+l,sides=28,wrinkles=.055)
    ellipsoid('Shoe_'+l,(s*.14,-.06,.14),(.138,.241,.115),black,'Foot_'+l,seg=32,rings=16)
    ellipsoid('Sole_'+l,(s*.14,-.066,.059),(.143,.242,.038),suit,'Foot_'+l,seg=32,rings=12)
    for i in range(4):
        yy=-.09+i*.04
        tube('Lace_'+l+str(i),[(s*.14-.065,yy,.226),(s*.14+.065,yy+.019,.227)],.006,suit,'Foot_'+l,sides=6)
    ellipsoid('Button_'+l,(s*.126,-.198,1.21),(.023,.011,.023),black,'Spine',seg=16,rings=10)

mesh('Tie', [(-.044,-.218,1.535),(.044,-.218,1.535),(.044,-.221,1.36),(.071,-.229,1.08),(0,-.234,1.02),(-.071,-.229,1.08),(-.044,-.221,1.36)],[(0,1,2,6),(6,2,3,5),(5,3,4)],tie,'Tie')
ellipsoid('Tie_knot',(0,-.231,1.566),(.049,.029,.056),tie,'Spine',seg=20,rings=12)
mesh('Pocket_square',[(.13,-.176,1.43),(.13,-.183,1.48),(.157,-.185,1.463),(.181,-.176,1.488),(.21,-.16,1.455),(.216,-.157,1.43)],[(0,1,2),(0,2,3),(0,3,4),(0,4,5)],shirt,'Spine')

def cards(name, specs, bone):
    vs=[];fs=[];uv=[]
    for origin, direction, width, curl in specs:
        origin, direction = Vector(origin),Vector(direction)
        # Card width across strand flow, facing generally toward the camera.
        across = direction.cross(Vector((0,-1,.15))).normalized()
        if across.length < .1:
            across=Vector((1,0,0))
        base=len(vs)
        for j in range(5):
            t=j/4
            center=origin+direction*t+Vector((0,curl*math.sin(t*math.pi),0))
            for sign in (-1,1):
                vs.append(tuple(center+across*width*.5*sign))
                uv.append(((sign+1)/2,t))
        for j in range(4):
            k=base+j*2; fs.append((k,k+1,k+3,k+2))
    return mesh(name,vs,fs,hair,bone,uv)

for s,l in ((-1,'R'),(1,'L')):
    specs=[]
    for i in range(64):
        z=random.uniform(2.13,2.48)
        yy=random.uniform(-.045,.16)
        xx=s*(.317+random.uniform(-.017,.026))
        specs.append(((xx,yy,z),(s*random.uniform(.023,.075),random.uniform(-.015,.07),random.uniform(-.17,.036)),random.uniform(.018,.04),random.uniform(-.016,.016)))
    cards('Hair_cards_'+l,specs,'Head')
    specs=[]
    for i in range(18):
        xx=s*(.056+random.random()*.205)
        z=2.41+.03*math.sin((abs(xx)-.056)/.205*math.pi)
        specs.append(((xx,-.319,z),(s*random.uniform(.026,.047),-.008,random.uniform(-.003,.029)),.026,.003))
    cards('Brow_cards_'+l,specs,'Brow_'+l)

# Resolve the organic skin into real connected topology BEFORE skin weighting.
# QuadriFlow is automated retopology, not hand-placed animation edge loops.
def activate(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active=obj

def clean_mesh(obj):
    bm=bmesh.new();bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm,verts=list(bm.verts),dist=.000001)
    bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
    bm.to_mesh(obj.data);bm.free();obj.data.update()

def voxel_surface(obj, size):
    activate(obj)
    mod=obj.modifiers.new('Continuous volume union','REMESH')
    mod.mode='VOXEL';mod.voxel_size=size;mod.use_smooth_shade=True
    bpy.ops.object.modifier_apply(modifier=mod.name)

def smooth_surface(obj, iterations):
    activate(obj)
    mod=obj.modifiers.new('Foam surface relaxation','SMOOTH')
    mod.factor=.65;mod.iterations=iterations
    bpy.ops.object.modifier_apply(modifier=mod.name)

def union_parts(name, selected, size):
    for obj in selected:clean_mesh(obj)
    activate(selected[0])
    for obj in selected:obj.select_set(True)
    bpy.ops.object.join()
    obj=bpy.context.object;obj.name=name
    voxel_surface(obj,size)
    smooth_surface(obj,5)
    return obj

def quad_surface(obj, faces):
    activate(obj)
    print('Retopology '+obj.name,flush=True)
    bpy.ops.object.quadriflow_remesh(mode='FACES',target_faces=faces,
        use_mesh_symmetry=False,use_preserve_sharp=False,use_preserve_boundary=False,
        preserve_attributes=False,smooth_normals=True,seed=78)
    clean_mesh(obj)
    # Automated UV islands are sufficient for the tiling felt micro-normal;
    # they are not a hand-painted facial texture/production UV layout.
    bpy.ops.object.mode_set(mode='EDIT');bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=1.15,island_margin=.025)
    bpy.ops.object.mode_set(mode='OBJECT')
    for uv in obj.data.uv_layers.active.data:uv.uv*=4
    for p in obj.data.polygons:p.use_smooth=True

head=union_parts('Head_skin',[o for o in list(bpy.context.scene.objects)
    if o.type=='MESH' and o.get('bind_bone')=='Head' and o.data.materials[0]==skin
    and o.name not in ('Nose','Nose_root')],.005)
cutter_center=Vector((0,-.365,1.997));cutter_scale=Vector((.274,.385,.052))
cutter=ellipsoid('Mouth_cutting_tool',cutter_center,cutter_scale,mouthmat,seg=64,rings=32)
clean_mesh(cutter);activate(head)
mod=head.modifiers.new('Actual recessed oral cavity','BOOLEAN')
mod.operation='DIFFERENCE';mod.solver='EXACT';mod.object=cutter
bpy.ops.object.modifier_apply(modifier=mod.name)
bpy.data.objects.remove(cutter,do_unlink=True)
# Fuse the hanging nose after cutting the cavity, so the cutter doesn't slice
# its tip flat along the upper mouth. The final nose is still the same surface.
head=union_parts('Head_skin',[head,bpy.data.objects['Nose'],bpy.data.objects['Nose_root']],.004)
smooth_surface(head,3)
quad_surface(head,3900)
head['bind_bone']='face'
head_felt=skin.copy();head_felt.name='Head_felt'
head.data.materials.clear();head.data.materials.append(head_felt)
shade=head.data.color_attributes.new(name='MouthShade',type='FLOAT_COLOR',domain='POINT')
for v in head.data.vertices:
    c=v.co;delta=c-cutter_center
    implicit=sum((delta[i]/cutter_scale[i])**2 for i in range(3))
    gradient=Vector(tuple(delta[i]/cutter_scale[i]**2 for i in range(3)))
    # Vertex interpolation puts the felt-to-dark transition inside the cavity,
    # avoiding the stair-stepped polygon material boundary at the lip.
    depth=max(0,min(1,(c.y+.31)/.04))
    inside=max(0,min(1,(1.4-implicit)/.25)) if v.normal.dot(gradient)<0 else 0
    dark=depth*inside
    shade.data[v.index].color=(1-dark*.97,1-dark*.985,1-dark*.98,1)
nodes=head_felt.node_tree.nodes;links=head_felt.node_tree.links
bs=nodes.get('Principled BSDF');original=bs.inputs['Base Color'].links[0].from_socket
vc=nodes.new('ShaderNodeVertexColor');vc.layer_name='MouthShade'
mix=nodes.new('ShaderNodeMixRGB');mix.blend_type='MULTIPLY';mix.inputs[0].default_value=1
links.new(original,mix.inputs[1]);links.new(vc.outputs['Color'],mix.inputs[2]);links.new(mix.outputs[0],bs.inputs['Base Color'])
for l in ('L','R'):
    hand=union_parts('Hand_mesh_'+l,[o for o in list(bpy.context.scene.objects)
        if o.type=='MESH' and o.get('bind_bone')=='Hand_'+l],.0025)
    quad_surface(hand,650)
    hand['bind_bone']='Hand_'+l

def topology_stats(obj):
    bm=bmesh.new();bm.from_mesh(obj.data)
    unseen=set(bm.verts);components=0
    while unseen:
        components+=1;stack=[unseen.pop()]
        while stack:
            for edge in stack.pop().link_edges:
                for vert in edge.verts:
                    if vert in unseen:unseen.remove(vert);stack.append(vert)
    result={'components':components,'nonManifoldEdges':sum(not e.is_manifold for e in bm.edges),
        'vertices':len(bm.verts),'faces':len(bm.faces)}
    bm.free()
    if components!=1 or result['nonManifoldEdges']:
        raise RuntimeError(obj.name+' is not a single watertight surface: '+str(result))
    return result
organic_topology={name:topology_stats(bpy.data.objects[name]) for name in ('Head_skin','Hand_mesh_L','Hand_mesh_R')}
objects=[o for o in bpy.context.scene.objects if o.type=='MESH']

# A compact export skeleton, with explicit chain ends, no animation clips.
bpy.ops.object.armature_add(location=(0,0,0))
rig=bpy.context.object
rig.name='Sammy_Rig'
rig.show_in_front=True
bpy.ops.object.mode_set(mode='EDIT')
rig.data.edit_bones.remove(rig.data.edit_bones[0])
bone_specs=[('Root',(0,0,0),(0,0,.25),None),('Pelvis',(0,0,.95),(0,0,1.13),'Root'),('Spine',(0,0,1.13),(0,0,1.64),'Pelvis'),('Head',(0,0,1.70),(0,0,2.30),'Spine'),('Jaw',(0,.045,2.012),(0,-.18,1.985),'Head'),('Tie',(0,-.21,1.55),(0,-.23,1.06),'Spine')]
for s,l in ((-1,'R'),(1,'L')):
    bone_specs.extend([
        ('Brow_'+l,(s*.153,-.29,2.40),(s*.153,-.29,2.47),'Head'),
        ('Lid_'+l,(s*.153,-.259,2.267),(s*.153,-.259,2.34),'Head'),
        ('UpperArm_'+l,(s*.245,.035,1.525),(s*.475,.003,1.335),'Spine'),
        ('Forearm_'+l,(s*.475,.003,1.335),(s*.637,-.027,1.147),'UpperArm_'+l),
        ('Hand_'+l,(s*.637,-.027,1.147),(s*.735,-.03,1.015),'Forearm_'+l),
        ('HandEnd_'+l,(s*.735,-.03,1.015),(s*.756,-.03,.99),'Hand_'+l),
        ('Thigh_'+l,(s*.125,.03,1.02),(s*.139,.023,.57),'Pelvis'),
        ('Shin_'+l,(s*.139,.023,.57),(s*.139,.025,.23),'Thigh_'+l),
        ('Foot_'+l,(s*.139,.025,.23),(s*.139,-.20,.12),'Shin_'+l),
        ('ToeEnd_'+l,(s*.139,-.20,.12),(s*.139,-.26,.12),'Foot_'+l),
    ])
for name,head,tail,parent in bone_specs:
    b=rig.data.edit_bones.new(name); b.head=head; b.tail=tail
    if parent: b.parent=rig.data.edit_bones[parent]
bpy.ops.object.mode_set(mode='OBJECT')

for obj in objects:
    bind=obj['bind_bone']
    obj.parent=rig
    mod=obj.modifiers.new('Procedural skeleton','ARMATURE'); mod.object=rig
    if bind=='face':
        groups=[obj.vertex_groups.new(name='Head'),obj.vertex_groups.new(name='Jaw')]
        for v in obj.data.vertices:
            # Lower lip + chin pivot together, feathered into the connected
            # cheek corners and back of skull. The upper lip never follows jaw.
            lower=max(0,min(1,(2.002-v.co.z)/.072))
            front=max(0,min(1,(.11-v.co.y)/.24))
            weight=(lower*lower*(3-2*lower))*(front*front*(3-2*front))
            if weight<1:groups[0].add([v.index],1-weight,'REPLACE')
            if weight>0:groups[1].add([v.index],weight,'REPLACE')
    elif bind.startswith('arm:'):
        l=bind[-1]
        names=['UpperArm_'+l,'Forearm_'+l]
        groups=[obj.vertex_groups.new(name=n) for n in names]
        for v in obj.data.vertices:
            weight=max(0,min(1,(abs(v.co.x)-.41)/.135))
            if weight<1:groups[0].add([v.index],1-weight,'REPLACE')
            if weight>0:groups[1].add([v.index],weight,'REPLACE')
    elif bind.startswith('leg:'):
        l=bind[-1];groups=[obj.vertex_groups.new(name='Thigh_'+l),obj.vertex_groups.new(name='Shin_'+l)]
        for v in obj.data.vertices:
            weight=max(0,min(1,(.66-v.co.z)/.18))
            if weight<1:groups[0].add([v.index],1-weight,'REPLACE')
            if weight>0:groups[1].add([v.index],weight,'REPLACE')
    else:
        obj.vertex_groups.new(name=bind).add(list(range(len(obj.data.vertices))),1,'REPLACE')

# Merge within logical parts/materials to keep phone draw calls modest while
# retaining glasses, tie, jacket, hands, eyes, lids and hair as separate objects.
def merge_group(name, selected):
    if len(selected)<2: return
    bpy.ops.object.select_all(action='DESELECT')
    for obj in selected: obj.select_set(True)
    bpy.context.view_layer.objects.active=selected[0]
    bpy.ops.object.join()
    selected[0].name=name

merge_group('Glasses',glass_parts)
for s,l in ((-1,'R'),(1,'L')):
    merge_group('Hand_mesh_'+l,[o for o in list(bpy.context.scene.objects) if o.type=='MESH' and (o.name.startswith('Finger_'+l) or o.name.startswith('Finger_tip_'+l) or o.name in ('Palm_'+l,'Thumb_'+l))])
    merge_group('Eyes_dark_'+l,[bpy.data.objects['Iris_'+l],bpy.data.objects['Pupil_'+l]])
    merge_group('Shoe_details_'+l,[o for o in list(bpy.context.scene.objects) if o.name.startswith('Lace_'+l) or o.name=='Sole_'+l])
merge_group('Face_felt',[o for o in list(bpy.context.scene.objects) if o.type=='MESH' and o.get('bind_bone')=='Head' and o.data.materials[0]==skin])
merge_group('Jacket_details',[o for o in list(bpy.context.scene.objects) if o.type=='MESH' and o.get('bind_bone')=='Spine' and o.data.materials[0]==suit])
merge_group('Linen',[o for o in list(bpy.context.scene.objects) if o.type=='MESH' and o.data.materials[0]==shirt])

meshes=[o for o in bpy.context.scene.objects if o.type=='MESH']
for obj in meshes:
    bm=bmesh.new();bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm,verts=list(bm.verts),dist=.000001)
    bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
    bm.to_mesh(obj.data);bm.free();obj.data.update()
stats={'name':'Sammy Schmooz','version':'continuous-skin-02','blender':bpy.app.version_string,'bindPose':'A pose; mouth slightly open','triangles':sum(sum(len(p.vertices)-2 for p in o.data.polygons) for o in meshes),'vertices':sum(len(o.data.vertices) for o in meshes),'objects':len(meshes),'bones':len(rig.data.bones),'maxInfluences':2,'quadFaces':sum(sum(len(p.vertices)==4 for p in o.data.polygons) for o in meshes),'totalFaces':sum(len(o.data.polygons) for o in meshes),'organicTopology':organic_topology,'materials':[m.name for m in bpy.data.materials if m.users],'boneNames':[b.name for b in rig.data.bones]}
rig['asset_notes']='Procedural animation only. Preserve bind quaternions. Hair is alpha cutout; no strand simulation.'
bpy.ops.object.select_all(action='DESELECT')
rig.select_set(True)
for o in meshes:o.select_set(True)
bpy.context.view_layer.objects.active=rig
bpy.ops.export_scene.gltf(filepath=str(PUBLIC/'sammy.glb'),export_format='GLB',use_selection=True,export_animations=False,export_skins=True,export_yup=True,export_tangents=False,export_extras=True,export_vertex_color='NAME',export_vertex_color_name='MouthShade',export_all_vertex_colors=False)
stats['glbBytes']=(PUBLIC/'sammy.glb').stat().st_size
(PUBLIC/'asset-manifest.json').write_text(json.dumps(stats,indent=2)+'\n')

# Presentation setup saved in the native editable project, never exported.
scene=bpy.context.scene
scene.render.engine='CYCLES'
scene.cycles.samples=32
scene.cycles.use_denoising=True
scene.render.resolution_x=1100;scene.render.resolution_y=1400;scene.render.resolution_percentage=100
scene.world=bpy.data.worlds.new('Sammy_studio_world')
scene.world.color=(.16,.16,.16)
scene.view_settings.view_transform='AgX'
def aim(obj, point):obj.rotation_euler=(Vector(point)-obj.location).to_track_quat('-Z','Y').to_euler()
bpy.ops.object.camera_add(location=(3.3,-7.6,3.2))
camera=bpy.context.object;camera.name='Presentation_camera';aim(camera,(0,0,1.4));camera.data.type='ORTHO';camera.data.ortho_scale=3.05;scene.camera=camera
for name,loc,power,size,color in [('Key',(-3,-4,6),700,4,(1,.87,.71)),('Fill',(3,-2,4),450,3,(.78,.86,1)),('Rim',(2,3,5),950,3,(1,.90,.74))]:
    bpy.ops.object.light_add(type='AREA',location=loc)
    obj=bpy.context.object;obj.name=name;obj.data.energy=power;obj.data.shape='DISK';obj.data.size=size;obj.data.color=color;aim(obj,(0,0,1.5))
ground=material('Studio_ground',(.24,.22,.19),1)
bpy.ops.mesh.primitive_plane_add(size=200,location=(0,0,.015))
bpy.context.object.name='Presentation_ground';bpy.context.object.data.materials.append(ground)
for area in bpy.context.screen.areas if bpy.context.screen else []:
    if area.type=='VIEW_3D':
        area.spaces.active.region_3d.view_perspective='CAMERA'
bpy.ops.object.select_all(action='DESELECT')
rig.select_set(True);bpy.context.view_layer.objects.active=rig
bpy.ops.wm.save_as_mainfile(filepath=str(SOURCE/'sammy.blend'))
scene.render.filepath=str(SOURCE/'renders'/'sammy-three-quarter.png')
bpy.ops.render.render(write_still=True)
print('SAMMY_ASSET '+json.dumps(stats))
