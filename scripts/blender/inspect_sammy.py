"""Render editable quad topology from the saved asset, without modifying it."""
import bpy
from pathlib import Path
from mathutils import Vector

root=Path(__file__).resolve().parents[2]
asset=root/'assets'/'sammy'
bpy.ops.wm.open_mainfile(filepath=str(asset/'sammy.blend'))
scene=bpy.context.scene
head=bpy.data.objects['Head_skin']
for obj in scene.objects:
    if obj.type=='MESH':obj.hide_render=obj!=head

def matte(name,color):
    mat=bpy.data.materials.new(name);mat.use_nodes=True
    shader=mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value=(*color,1)
    shader.inputs['Roughness'].default_value=1
    return mat

head.data.materials.clear();head.data.materials.append(matte('Inspection_clay',(.5,.37,.23)))
wire=head.copy();wire.data=head.data.copy();bpy.context.collection.objects.link(wire)
wire.data.materials.clear();wire.data.materials.append(matte('Topology_lines',(.035,.025,.017)))
mod=wire.modifiers.new('Actual source quads','WIREFRAME');mod.thickness=.00065;mod.offset=1
wire.hide_render=False
camera=scene.camera;camera.location=(1,-2.9,2.7)
camera.rotation_euler=(Vector((0,-.02,2.225))-camera.location).to_track_quat('-Z','Y').to_euler()
camera.data.ortho_scale=.96
scene.render.resolution_x=1050;scene.render.resolution_y=1050
scene.render.filepath=str(asset/'renders'/'sammy-head-topology.png')
bpy.ops.render.render(write_still=True)
print('Inspection render only; native asset was not overwritten.')
