# /// script
# requires-python = "==3.11.*"
# dependencies = ["bpy==5.0.1", "numpy", "pillow"]
# ///
"""Furniture as code, with Blender as a Python module (no Blender installation needed; the first run downloads about 400 MB).

  uv run furniture.py build OUTDIR [sofa,table]     one GLB per piece. For the example app: example/public/furniture
  uv run furniture.py check OUTDIR                  faces seen from behind, edges too long for light per vertex, backs in front, missing feet
  uv run furniture.py sheet OUTDIR OUT.png          every piece rendered with Cycles on one page. Look at it before anything else

Rules: metres, origin on the floor in the middle, front to -y (which becomes +z in glTF and three.js). A material is only a
NAME, a slot such as 'fabric' or 'wood'; the app decides what it looks like, so every piece can be recoloured.
The pieces at the end are examples. Write your own from photos and the sizes in the documents.
"""

import json, math, os, random, sys
import bpy, bmesh
from mathutils import Matrix, Vector, noise
from mathutils.bvhtree import BVHTree

MAXE = 0.11  # longest edge: light is stored per vertex, so a large flat top needs points in its middle


# ---------- from mesh to object
def material(slot):
    return bpy.data.materials.get(slot) or bpy.data.materials.new(slot)


def apply_modifiers(o):
    g = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(g), preserve_all_data_layers=True, depsgraph=g)
    o.modifiers.clear()
    o.data = me


def finish(bm, slot, loc=(0, 0, 0), rot=(0, 0, 0), angle=35, weighted=True, grain=None):
    """bmesh or object -> shaded object with UVs in metres, u along the grain (default: the longest side)"""
    if isinstance(bm, bmesh.types.BMesh):
        me = bpy.data.meshes.new(slot)
        bm.to_mesh(me)
        bm.free()
        o = bpy.data.objects.new(slot, me)
        bpy.context.scene.collection.objects.link(o)
    else:
        o = bm
    o.location, o.rotation_euler = loc, rot
    if grain is None:
        size = [max(v.co[i] for v in o.data.vertices) - min(v.co[i] for v in o.data.vertices) for i in range(3)]
        grain = size.index(max(size))
    if not o.data.uv_layers:
        o.data.uv_layers.new(name="UVMap")
    uv, shift = o.data.uv_layers.active.data, random.random() * 7  # shifted, so that two boards never show the same grain
    for p in o.data.polygons:
        p.use_smooth = True
        a, b = [i for i in range(3) if i != max(range(3), key=lambda i: abs(p.normal[i]))]
        if b == grain:
            a, b = b, a
        for l in p.loop_indices:
            c = o.data.vertices[o.data.loops[l].vertex_index].co
            uv[l].uv = (c[a] + shift, c[b] + shift * 0.37)
    o.data.set_sharp_from_angle(angle=math.radians(angle))
    if weighted:  # large faces look flat although their edges are rounded
        m = o.modifiers.new("n", "WEIGHTED_NORMAL")
        m.keep_sharp = True
        apply_modifiers(o)
    o.data.transform(o.matrix_basis)
    o.matrix_basis = Matrix.Identity(4)
    o.data.materials.clear()
    o.data.materials.append(material(slot))
    return o


# ---------- shapes
def grid_box(sx, sy, sz, step=MAXE, n=None):
    """box whose sides are even grids: light per vertex shows no streaks"""
    nx, ny, nz = n or [max(1, math.ceil(s / step)) for s in (sx, sy, sz)]
    bm, vs = bmesh.new(), {}

    def v(i, j, k):
        if (i, j, k) not in vs:
            vs[i, j, k] = bm.verts.new(((i / nx - 0.5) * sx, (j / ny - 0.5) * sy, (k / nz - 0.5) * sz))
        return vs[i, j, k]

    for i in range(nx):
        for j in range(ny):
            bm.faces.new((v(i, j, 0), v(i, j + 1, 0), v(i + 1, j + 1, 0), v(i + 1, j, 0)))
            bm.faces.new((v(i, j, nz), v(i + 1, j, nz), v(i + 1, j + 1, nz), v(i, j + 1, nz)))
        for k in range(nz):
            bm.faces.new((v(i, 0, k), v(i + 1, 0, k), v(i + 1, 0, k + 1), v(i, 0, k + 1)))
            bm.faces.new((v(i, ny, k), v(i, ny, k + 1), v(i + 1, ny, k + 1), v(i + 1, ny, k)))
    for j in range(ny):
        for k in range(nz):
            bm.faces.new((v(0, j, k), v(0, j, k + 1), v(0, j + 1, k + 1), v(0, j + 1, k)))
            bm.faces.new((v(nx, j, k), v(nx, j + 1, k), v(nx, j + 1, k + 1), v(nx, j, k + 1)))
    return bm


def box(size, at, slot, r=0.004, rot=(0, 0, 0), grain=None):
    """board or cabinet. The small rounding catches light; without it everything looks like cardboard"""
    bm = grid_box(*size)
    bm.normal_update()
    edges = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > 0.7]
    bmesh.ops.bevel(bm, geom=edges, offset=min(r, 0.45 * min(size)), segments=2, profile=0.5, affect="EDGES", clamp_overlap=True)
    return finish(bm, slot, at, rot, grain=grain)


def soft(size, at, slot, r=0.06, puff=0.012, wrinkle=0.004, rot=(0, 0, 0), seed=0):
    """upholstery: round edges, top and bottom bulging, faint unevenness"""
    bm = grid_box(*size, step=0.055)
    h = [s / 2 for s in size]
    r = min(r, *(0.98 * a for a in h))
    for v in bm.verts:
        q = Vector([max(-h[i] + r, min(h[i] - r, v.co[i])) for i in range(3)])
        d = v.co - q
        n = d.normalized() if d.length > 1e-6 else Vector()
        c = q + n * r
        u, w = c.x / h[0], c.y / h[1]
        c.z += math.copysign(puff * (max(0, 1 - u * u) * max(0, 1 - w * w)) ** 0.6, c.z)
        p = c * 5 + Vector((seed * 3.1, seed * 7, 0))
        v.co = c + n * noise.noise(p) * wrinkle
    return finish(bm, slot, at, rot, angle=80, weighted=False)


def turned(profile, slot, at=(0, 0, 0), sides=48):
    """lathe from [(radius, height), ...], bottom to top. For a closed body begin and end with radius 0"""
    pts = [profile[0]]
    for a, b in zip(profile, profile[1:]):
        n = max(1, math.ceil(math.dist(a, b) / (MAXE * 0.8)))
        pts += [(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) for i in range(1, n + 1)]
    bm = bmesh.new()
    rings = [
        [bm.verts.new((0, 0, z))]
        if r < 1e-5
        else [bm.verts.new((r * math.cos(2 * math.pi * i / sides), r * math.sin(2 * math.pi * i / sides), z)) for i in range(sides)]
        for r, z in pts
    ]
    for A, B in zip(rings, rings[1:]):
        for i in range(sides):
            j = (i + 1) % sides
            if len(A) == 1 and len(B) == 1:
                continue
            bm.faces.new((A[0], B[j], B[i]) if len(A) == 1 else (A[i], A[j], B[0]) if len(B) == 1 else (A[i], A[j], B[j], B[i]))
    if profile[0][0] < 1e-5 and profile[-1][0] < 1e-5:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return finish(bm, slot, at, angle=40, weighted=False)


def tube(points, r, slot, r2=None, sides=12):
    """round bar through points, r at the start and r2 at the end: legs, frames, cables, handles"""
    P = [Vector(points[0])]
    for a, b in zip(map(Vector, points), map(Vector, points[1:])):
        n = max(1, math.ceil((b - a).length / 0.15))
        P += [a.lerp(b, i / n) for i in range(1, n + 1)]
    bm, rings, up = bmesh.new(), [], None
    for i, p in enumerate(P):
        t = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized()
        up = up or (Vector((0, 0, 1)) if abs(t.z) < 0.9 else Vector((1, 0, 0)))
        s = t.cross(up).normalized()
        up = s.cross(t).normalized()
        k = r + ((r if r2 is None else r2) - r) * i / (len(P) - 1)
        rings.append([bm.verts.new(p + (s * math.cos(2 * math.pi * q / sides) + up * math.sin(2 * math.pi * q / sides)) * k) for q in range(sides)])
    for A, B in zip(rings, rings[1:]):
        for q in range(sides):
            bm.faces.new((A[q], A[(q + 1) % sides], B[(q + 1) % sides], B[q]))
    bm.faces.new(rings[0][::-1])
    bm.faces.new(rings[-1])
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return finish(bm, slot, angle=50, weighted=False)


# ---------- cloth. A real simulation takes seconds and looks better than any modelled fold
def simulate(o, frames):
    s = bpy.context.scene
    s.frame_start, s.frame_end = 1, frames
    o.modifiers["cloth"].point_cache.frame_end = frames
    for f in range(1, frames + 1):
        s.frame_set(f)
    apply_modifiers(o)
    s.frame_set(1)


def pillow(w, d, slot, at=(0, 0, 0), rot=(0, 0, 0), pressure=4.0):
    """a flat envelope, blown up"""
    o = finish(grid_box(w, d, 0.03, n=(26, max(8, int(26 * d / w)), 2)), slot, weighted=False)
    c = o.modifiers.new("cloth", "CLOTH").settings
    c.quality, c.mass, c.bending_stiffness = 6, 0.25, 0.25
    c.tension_stiffness = c.compression_stiffness = 16
    c.shear_stiffness = 8
    c.use_pressure, c.uniform_pressure_force = True, pressure
    c.effector_weights.gravity = 0
    simulate(o, 28)
    return finish(o, slot, at, rot, angle=80, weighted=False)


def drape(w, d, slot, on, z, at=(0, 0), thick=0.012, frames=70, n=70):
    """a sheet that falls on objects: duvet, throw, tablecloth"""
    m = max(8, int(n * d / w))
    bm = bmesh.new()
    V = [
        [
            bm.verts.new((x := (i / n - 0.5) * w + at[0], y := (j / m - 0.5) * d + at[1], z + 0.024 * noise.noise(Vector((x * 4, y * 4, 0)))))
            for i in range(n + 1)
        ]
        for j in range(m + 1)
    ]
    for j in range(m):
        for i in range(n):
            bm.faces.new((V[j][i], V[j][i + 1], V[j + 1][i + 1], V[j + 1][i]))
    o = finish(bm, slot, weighted=False)
    for c in on:
        c.modifiers.new("hit", "COLLISION")
        c.collision.thickness_outer, c.collision.cloth_friction = 0.008, 12
    k = o.modifiers.new("cloth", "CLOTH")
    s, h = k.settings, k.collision_settings
    s.quality, s.mass, s.bending_stiffness, s.air_damping = 8, 0.35, 0.4, 2
    s.tension_stiffness = s.compression_stiffness = 18
    s.shear_stiffness = 6
    h.collision_quality, h.distance_min, h.use_self_collision, h.self_distance_min = 4, 0.008, True, 0.006
    simulate(o, frames)
    for c in on:
        c.modifiers.remove(c.modifiers["hit"])
    t = o.modifiers.new("t", "SOLIDIFY")
    t.thickness, t.offset = thick, 1
    apply_modifiers(o)
    return finish(o, slot, angle=80, weighted=False)


# ---------- example pieces
def sofa(w=2.0, d=0.9):  # w and d are the outer sizes, as in a catalogue
    soft((w - 0.04, d - 0.06, 0.20), (0, 0, 0.23), "fabric", r=0.05, puff=0)
    for s in (-1, 1):
        soft((w / 2 - 0.10, d - 0.26, 0.17), (s * (w / 4 - 0.05), -0.08, 0.41), "fabric", seed=s)
        soft((w / 2 - 0.10, 0.18, 0.42), (s * (w / 4 - 0.05), d / 2 - 0.22, 0.66), "fabric", r=0.08, rot=(math.radians(-10), 0, 0), seed=s + 5)
        soft((0.15, d, 0.36), (s * (w / 2 - 0.075), 0, 0.42), "fabric", r=0.06, puff=0)
        for y in (-1, 1):
            tube([(s * (w / 2 - 0.10), y * (d / 2 - 0.10), 0.14), (s * (w / 2 - 0.08), y * (d / 2 - 0.08), 0)], 0.018, "metal", 0.012)
    soft((w - 0.1, 0.14, 0.58), (0, d / 2 - 0.07, 0.46), "fabric", r=0.06, puff=0)


def table(r=0.45, h=0.74):
    turned([(0, h - 0.028), (r - 0.012, h - 0.028), (r, h - 0.016), (r, h - 0.006), (r - 0.006, h), (0, h)], "wood")
    turned([(0, 0), (0.24, 0), (0.24, 0.012), (0.06, 0.05), (0.035, 0.14), (0.035, h - 0.10), (0.09, h - 0.028), (0, h - 0.028)], "metal")


def bed(w=1.6, d=2.0):
    box((w + 0.06, d + 0.04, 0.22), (0, 0, 0.21), "wood")
    box((w + 0.10, 0.07, 1.0), (0, d / 2 + 0.05, 0.5), "wood")
    mattress = soft((w, d, 0.22), (0, 0, 0.43), "sheet", r=0.06, puff=0.005)
    drape(w + 0.46, 1.62, "duvet", [mattress], 0.62, at=(0, -0.28), thick=0.03)
    for s in (-1, 1):
        pillow(0.68, 0.46, "pillow", (s * 0.39, d / 2 - 0.30, 0.64), (math.radians(14), 0, 0))
        box((0.06, 0.06, 0.11), (s * (w / 2 - 0.05), 0.10 - d / 2, 0.055), "metal")


def chair():
    soft((0.44, 0.43, 0.05), (0, -0.015, 0.455), "fabric", r=0.022, puff=0.006)
    box((0.38, 0.018, 0.17), (0, 0.212, 0.73), "wood", r=0.006, rot=(math.radians(-6), 0, 0))
    for s in (-1, 1):
        tube([(s * 0.185, -0.185, 0.44), (s * 0.205, -0.215, 0)], 0.016, "wood", 0.012)
        tube([(s * 0.205, 0.235, 0), (s * 0.19, 0.185, 0.44), (s * 0.185, 0.225, 0.82)], 0.014, "wood", 0.013)
        tube([(s * 0.185, -0.185, 0.425), (s * 0.19, 0.185, 0.425)], 0.011, "wood")


PIECES = {"sofa": sofa, "table": table, "bed": bed, "chair": chair}
SEATS = {"sofa", "chair"}  # checked for a back that is behind


# ---------- commands
def build(out, names=None):
    os.makedirs(out, exist_ok=True)
    for name in names.split(",") if names else PIECES:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        random.seed(name)  # hash(name) would differ from run to run
        PIECES[name]()
        bpy.ops.object.select_all(action="SELECT")
        bpy.context.view_layer.objects.active = bpy.data.objects[0]
        bpy.ops.object.join()  # one primitive per slot is left
        bpy.ops.export_scene.gltf(filepath=f"{out}/{name}.glb", export_format="GLB", export_apply=True)
        print(name, len(bpy.context.object.data.vertices), "vertices")


def load(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    return [o for o in bpy.data.objects if o not in before and o.type == "MESH"]


def glbs(d):
    return [f[:-4] for f in sorted(os.listdir(d)) if f.endswith(".glb")]


def check(d):
    bad = 0
    for name in glbs(d):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bm, slots = bmesh.new(), []
        for o in load(f"{d}/{name}.glb"):
            me = o.data
            me.transform(o.matrix_world)
            first = len(slots)
            slots += [s.name for s in me.materials]
            at = len(bm.faces)
            bm.from_mesh(me)
            bm.faces.ensure_lookup_table()
            for f in bm.faces[at:]:
                f.material_index += first
        bm.verts.ensure_lookup_table()
        co = [v.co for v in bm.verts]
        lo, hi = [Vector([fn(c[i] for c in co) for i in range(3)]) for fn in (min, max)]
        say = lambda m: print(f"{name}: {m}")
        # rays from all around: a surface that shows its back is invisible, or black, in the app
        tree, rnd, seen, back = BVHTree.FromBMesh(bm), random.Random(1), {}, {}
        for _ in range(4000):
            goal = Vector([rnd.uniform(lo[i], hi[i]) for i in range(3)])
            way = Vector([rnd.gauss(0, 1) for _ in range(3)]).normalized()
            way.z = -abs(way.z)
            hit, n, i, _ = tree.ray_cast(goal - way * 5, way)
            if hit:
                s = slots[bm.faces[i].material_index]
                seen[s] = seen.get(s, 0) + 1
                back[s] = back.get(s, 0) + (n.dot(way) > 0)
        for s, n in seen.items():
            if back[s] / n > 0.02:
                bad += 1
                say(f"{back[s] / n:.0%} of what is seen of '{s}' is its back side: flipped faces, or an open shell that needs an inside")
        longest = max(e.calc_length() for e in bm.edges)
        if longest > MAXE * 1.6:  # diagonals of the grid are longer than its sides
            bad += 1
            say(f"an edge of {longest:.2f} m: light per vertex will show streaks")
        if abs(lo.z) > 0.01:
            bad += 1
            say(f"stands {lo.z:+.3f} m from the floor")
        feet = [c for c in co if c.z < lo.z + 0.02]
        if any(not min(c[i] for c in feet) < (lo[i] + hi[i]) / 2 < max(c[i] for c in feet) for i in (0, 1)):
            bad += 1
            say("would tip over: nothing touches the floor on one side")
        if name in SEATS:
            top = [c.y for c in co if c.z > hi.z - 0.15]
            if sum(top) / len(top) < (lo.y + hi.y) / 2 + 0.05:
                bad += 1
                say("the back is in front")
        print(f"{name}: {hi.x - lo.x:.2f} wide, {hi.y - lo.y:.2f} deep, {hi.z - lo.z:.2f} high, {len(co)} vertices, slots {sorted(set(slots))}")
    sys.exit(bool(bad))


COLOUR = {
    "fabric": (0.62, 0.56, 0.48),
    "wood": (0.45, 0.28, 0.15),
    "metal": (0.03, 0.03, 0.03),
    "sheet": (0.8, 0.79, 0.77),
    "duvet": (0.78, 0.75, 0.70),
    "pillow": (0.82, 0.80, 0.77),
}


def sheet(d, out, px=520):
    from PIL import Image, ImageDraw

    tiles = []
    for name in glbs(d):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        sc = bpy.context.scene
        sc.render.engine = "CYCLES"
        prefs = bpy.context.preferences.addons["cycles"].preferences
        for kind in ("CUDA", "HIP", "METAL", "ONEAPI"):  # OptiX did not start inside WSL, CUDA did
            try:
                prefs.compute_device_type = kind
            except TypeError:
                continue
            prefs.get_devices()
            for x in prefs.devices:
                x.use = x.type == kind
            if any(x.use for x in prefs.devices):
                sc.cycles.device = "GPU"
                break
        sc.cycles.samples, sc.cycles.use_denoising = 48, True
        sc.render.resolution_x = sc.render.resolution_y = px
        sc.view_settings.view_transform = "AgX"
        sc.world = bpy.data.worlds.new("w")
        bg = sc.world.node_tree.nodes["Background"].inputs
        bg[0].default_value, bg[1].default_value = (0.9, 0.93, 1, 1), 0.55
        bpy.ops.mesh.primitive_plane_add(size=30)
        bpy.context.object.data.materials.append(material("ground"))
        obs = load(f"{d}/{name}.glb")
        pts = [o.matrix_world @ Vector(b) for o in obs for b in o.bound_box]
        lo, hi = [Vector([fn(p[i] for p in pts) for i in range(3)]) for fn in (min, max)]
        c, r = (lo + hi) / 2, (hi - lo).length / 2
        for m in bpy.data.materials:
            b = m.node_tree.nodes.get("Principled BSDF") if m.node_tree else None
            if b:
                b.inputs["Base Color"].default_value = (*COLOUR.get(m.name.split(".")[0], (0.6, 0.6, 0.58)), 1)
                b.inputs["Roughness"].default_value = 0.45 if m.name.startswith(("metal", "wood")) else 0.9
        light = bpy.data.lights.new("key", "AREA")
        light.energy, light.size = 130, 1.6
        cam = bpy.data.cameras.new("cam")
        cam.lens = 60
        for data, at in ((light, c + Vector((-2, -2.4, 3))), (cam, c + Vector((-0.62, -1, 0.52)).normalized() * r * 4)):
            o = bpy.data.objects.new(data.name, data)
            sc.collection.objects.link(o)
            o.location, o.rotation_euler = at, (c - at).to_track_quat("-Z", "Y").to_euler()
        sc.camera = o
        sc.render.filepath = f"{os.path.abspath(out)}.{name}.png"
        bpy.ops.render.render(write_still=True)
        im = Image.open(sc.render.filepath).convert("RGB")
        ImageDraw.Draw(im).text((10, 8), f"{name}  {hi.x - lo.x:.2f} x {hi.y - lo.y:.2f} x {hi.z - lo.z:.2f} m", fill="black")
        tiles.append(im)
        os.remove(sc.render.filepath)
    cols = min(4, len(tiles))
    page = Image.new("RGB", (cols * px, -(-len(tiles) // cols) * px))
    for i, t in enumerate(tiles):
        page.paste(t, (i % cols * px, i // cols * px))
    page.save(out)


if __name__ == "__main__":
    if len(sys.argv) < 3 or sys.argv[1] not in ("build", "check", "sheet"):
        sys.exit(__doc__)
    {"build": build, "check": check, "sheet": sheet}[sys.argv[1]](*sys.argv[2:])
