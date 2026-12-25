# Rúbrica · bucle de portada renderizado en Blender
# Uso: blender -b -P rubrica_loop.py -- <light|dark> <test|full|poster> <carpeta_salida>
#
# Una pila de hojas sobre la mesa. Cada 3,2 s cae una hoja nueva, se posa y
# la rúbrica se dibuja sola en tinta azul. La pila se hunde una hoja por ciclo
# para que su altura no cambie: el fotograma 288 es idéntico al 0 y el vídeo
# se repite sin costura.

import bpy
import math
import sys
import os
import numpy as np
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
VARIANT = argv[0] if len(argv) > 0 else "light"
MODE = argv[1] if len(argv) > 1 else "test"
OUT = argv[2] if len(argv) > 2 else os.path.join(os.path.dirname(__file__), "render")

# ---------------------------------------------------------------- tiempos
FPS = 30
C = 96                 # fotogramas entre hoja y hoja
F = 66                 # duración de la caída
SIGN_DELAY = 6         # respiro entre posarse y firmar
S = 34                 # duración del trazo de la rúbrica
LOOP = 3 * C           # 288 fotogramas = 9,6 s, patrón de 3 hojas
D = 0.00058            # grosor visible de cada hoja (exagerado a propósito)
Z_TOP = D * 21.5       # altura de la cara superior de la pila: unas 21 hojas a la vista
W, H = 0.210, 0.297    # A4 en metros

# ---------------------------------------------------------------- colores
def srgb_to_lin(c):
    c = c / 255.0
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

def hexlin(h, a=1.0):
    h = h.lstrip("#")
    return (srgb_to_lin(int(h[0:2], 16)), srgb_to_lin(int(h[2:4], 16)), srgb_to_lin(int(h[4:6], 16)), a)

def env_float(name, default):
    try:
        return float(os.environ.get(name, default))
    except ValueError:
        return default

# Valores calibrados con el modo "calib": la mesa a la izquierda del encuadre
# debe salir exactamente del color de fondo de la página (#f1f2ee claro, #0f1320 oscuro).
if VARIANT == "dark":
    WORLD = "#ffffff"
    PAPER = "#e4e7ee"
    INK = "#2a4ad6"
    KEY_POWER = env_float("RB_KEY", 14.0)
    FILL = env_float("RB_FILL", 0.34)
    # la mesa fuera del cono del flexo debe dar exactamente #0f1320
    _canvas = hexlin("#0f1320")
    _d = [min(1.0, c / (FILL * 0.973)) for c in _canvas[:3]]
    def _to_srgb(v):
        return 12.92 * v if v <= 0.0031308 else 1.055 * v ** (1 / 2.4) - 0.055
    DESK = os.environ.get("RB_DESK", "#%02x%02x%02x" % tuple(int(round(_to_srgb(c) * 255)) for c in _d))
else:
    DESK = os.environ.get("RB_DESK", "#f1f2ee")
    WORLD = "#ffffff"
    PAPER = "#fbfbf8"
    INK = "#2141c4"
    KEY_POWER = env_float("RB_KEY", 3.2)
    FILL = env_float("RB_FILL", 0.86)

# ---------------------------------------------------------------- escena limpia
bpy.ops.wm.read_factory_settings(use_empty=True)
try:
    bpy.context.preferences.edit.keyframe_new_interpolation_type = "LINEAR"
except Exception:
    pass
scene = bpy.context.scene
scene.render.fps = FPS
scene.frame_start = 1
scene.frame_end = LOOP

for engine in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT"):
    try:
        scene.render.engine = engine
        break
    except TypeError:
        continue

scene.render.resolution_x = 1920
scene.render.resolution_y = 1080
scene.render.resolution_percentage = 50 if MODE in ("test", "seam") else 100
try:
    scene.eevee.taa_render_samples = 16 if MODE == "test" else (32 if MODE == "seam" else 64)
except AttributeError:
    pass
for attr, val in (("use_raytracing", True), ("use_shadows", True), ("shadow_ray_count", 2), ("shadow_step_count", 8)):
    try:
        setattr(scene.eevee, attr, val)
    except AttributeError:
        pass
try:
    scene.render.use_motion_blur = MODE != "test"
    scene.render.motion_blur_shutter = 0.45
except AttributeError:
    pass

scene.view_settings.view_transform = "Standard"
scene.view_settings.look = "None"
scene.view_settings.exposure = 0.0
scene.view_settings.gamma = 1.0
scene.render.film_transparent = False

world = bpy.data.worlds.new("Mundo")
scene.world = world
world.use_nodes = True
bg = world.node_tree.nodes.get("Background")
bg.inputs[0].default_value = hexlin(WORLD)
bg.inputs[1].default_value = FILL

# ---------------------------------------------------------------- materiales
def principled(name, color, rough=0.5, spec=0.3):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes.get("Principled BSDF")
    p.inputs["Base Color"].default_value = color
    p.inputs["Roughness"].default_value = rough
    for key in ("Specular IOR Level", "Specular"):
        if key in p.inputs:
            p.inputs[key].default_value = spec
            break
    return m, p

desk_mat, _ = principled("Mesa", hexlin(DESK), rough=0.85, spec=0.15)
ink_mat, _ = principled("Tinta", hexlin(INK), rough=0.28, spec=0.55)
edge_mat, _ = principled("Canto", hexlin(PAPER), rough=0.7, spec=0.2)

# ---------------------------------------------------------------- texturas de página
TW, TH = 1024, 1448

def hexsrgb(h):
    h = h.lstrip("#")
    return np.array([int(h[0:2], 16) / 255.0, int(h[2:4], 16) / 255.0, int(h[4:6], 16) / 255.0], dtype=np.float32)

# la textura es una imagen de 8 bits en sRGB: los colores van sin linealizar
paper_rgb = hexsrgb(PAPER)
text_rgb = hexsrgb("#5b6170")
title_rgb = hexsrgb("#262a33")
rule_rgb = hexsrgb("#9aa0ac")
blue_rgb = hexsrgb("#b9c4ee")

def rng(seed):
    s = seed & 0xFFFFFFFF
    def nxt():
        nonlocal s
        s = (s * 1664525 + 1013904223) & 0xFFFFFFFF
        return s / 4294967296.0
    return nxt

def make_page(idx):
    img = np.empty((TH, TW, 4), dtype=np.float32)
    img[..., :3] = paper_rgb
    img[..., 3] = 1.0
    r = rng(97 + idx * 31)
    # coordenadas con origen arriba a la izquierda; numpy guarda de abajo arriba
    def rect(x, y, w, h, col):
        x0, x1 = int(x), int(x + w)
        y0, y1 = TH - int(y + h), TH - int(y)
        img[max(0, y0):max(0, y1), max(0, x0):max(0, x1), :3] = col
    M = 96
    y = 112
    # membrete
    rect(M, y, 210 + 60 * idx, 26, title_rgb); y += 46
    rect(M, y, 150, 12, text_rgb); y += 52
    rect(M, y, TW - 2 * M, 3, rule_rgb); y += 40
    if idx == 1:
        # tabla con casillas, como un modelo oficial
        rows, cols = 6, 4
        cw = (TW - 2 * M) / cols
        for i in range(rows + 1):
            rect(M, y + i * 54, TW - 2 * M, 3, rule_rgb)
        for j in range(cols + 1):
            rect(M + j * cw, y, 3, rows * 54, rule_rgb)
        for i in range(rows):
            for j in range(cols):
                if r() > 0.25:
                    rect(M + j * cw + 16, y + i * 54 + 22, (cw - 40) * (0.35 + 0.6 * r()), 11, text_rgb)
        y += rows * 54 + 56
    if idx == 2:
        # casillas de formulario
        for i in range(4):
            rect(M, y, 120, 11, text_rgb)
            bx = M + 150
            for b in range(12):
                rect(bx + b * 44, y - 14, 40, 3, rule_rgb)
                rect(bx + b * 44, y + 22, 40, 3, rule_rgb)
                rect(bx + b * 44, y - 14, 3, 39, rule_rgb)
                rect(bx + b * 44 + 37, y - 14, 3, 39, rule_rgb)
            y += 70
        y += 24
    # párrafos
    paragraphs = 4 if idx == 0 else 3 if idx == 2 else 2
    for p in range(paragraphs):
        lines = 4 + int(r() * 4)
        for l in range(lines):
            full = TW - 2 * M
            w = full if l < lines - 1 else full * (0.3 + 0.5 * r())
            # pequeñas variaciones como palabras sueltas
            x = M
            while x < M + w - 30:
                ww = 40 + r() * 110
                ww = min(ww, M + w - x)
                rect(x, y, ww, 11, text_rgb)
                x += ww + 14
            y += 27
        y += 26
        if y > TH - 420:
            break
    # bloque de firma: línea y etiqueta
    sy = TH - 230
    rect(TW - M - 400, sy, 400, 3, rule_rgb)
    rect(TW - M - 400, sy + 18, 120, 10, text_rgb)
    rect(M, sy + 18, 180, 10, text_rgb)
    # sello de registro tenue en una de las tres
    if idx == 0:
        rect(M, sy - 120, 230, 4, blue_rgb)
        rect(M, sy - 40, 230, 4, blue_rgb)
        rect(M, sy - 120, 4, 84, blue_rgb)
        rect(M + 226, sy - 120, 4, 84, blue_rgb)
        rect(M + 24, sy - 96, 180, 10, blue_rgb)
        rect(M + 24, sy - 70, 120, 10, blue_rgb)
    im = bpy.data.images.new(f"pagina_{idx}", TW, TH, alpha=False)
    im.pixels.foreach_set(img.ravel())
    im.update()
    return im

page_mats = []
for i in range(3):
    im = make_page(i)
    m, p = principled(f"Hoja_{i}", hexlin(PAPER), rough=0.62, spec=0.22)
    nt = m.node_tree
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = im
    tex.interpolation = "Cubic"
    nt.links.new(tex.outputs["Color"], p.inputs["Base Color"])
    page_mats.append(m)

# ---------------------------------------------------------------- geometría de una hoja
def sheet_mesh(name, mat_index, smooth=True):
    nx, ny = 24, 34
    verts, faces, uvs = [], [], []
    for j in range(ny + 1):
        for i in range(nx + 1):
            u, v = i / nx, j / ny
            verts.append(((u - 0.5) * W, (v - 0.5) * H, 0.0))
    for j in range(ny):
        for i in range(nx):
            a = j * (nx + 1) + i
            faces.append((a, a + 1, a + nx + 2, a + nx + 1))
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    uvl = me.uv_layers.new(name="UVMap")
    for poly in me.polygons:
        for li in poly.loop_indices:
            vi = me.loops[li].vertex_index
            x, y, _ = verts[vi]
            uvl.data[li].uv = (x / W + 0.5, y / H + 0.5)
    me.materials.append(page_mats[mat_index])
    me.materials.append(edge_mat)
    for poly in me.polygons:
        poly.use_smooth = smooth
    return me

# ---------------------------------------------------------------- rúbrica (la misma que el logotipo SVG)
# Puntos de control en una caja de 300 x 120 (y hacia abajo), como en el SVG del sitio.
RUBRICA = [
    (14, 86), (30, 52), (44, 24), (52, 46), (48, 84), (40, 100), (52, 92), (66, 60),
    (76, 44), (84, 62), (88, 78), (98, 56), (108, 48), (114, 66), (118, 80), (130, 36),
    (138, 18), (142, 44), (140, 88), (150, 72), (162, 58), (174, 66), (184, 74), (196, 56),
    (208, 46), (220, 60), (236, 70), (256, 64), (276, 58), (288, 70), (270, 88), (226, 98),
    (170, 100), (110, 98), (64, 94), (40, 90), (58, 84), (92, 82),
]

def catmull(points, samples=10):
    out = []
    pts = [points[0]] + points + [points[-1]]
    for i in range(1, len(pts) - 2):
        p0, p1, p2, p3 = (np.array(pts[i - 1]), np.array(pts[i]), np.array(pts[i + 1]), np.array(pts[i + 2]))
        for s in range(samples):
            t = s / samples
            t2, t3 = t * t, t * t * t
            q = 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
            out.append(q)
    out.append(np.array(points[-1]))
    return out

rub_pts = catmull(RUBRICA, 12)

def rubrica_curve(name):
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = 0.00078
    cu.bevel_resolution = 3
    cu.use_fill_caps = True
    try:
        cu.bevel_factor_mapping_end = "SPLINE"
        cu.bevel_factor_mapping_start = "SPLINE"
    except AttributeError:
        pass
    sp = cu.splines.new("POLY")
    sp.points.add(len(rub_pts) - 1)
    # caja de firma: 0,092 m de ancho sobre la línea de firma de la hoja
    bw = 0.094
    sx = bw / 300.0
    ox = W / 2 - 0.0188 - bw          # alineada con la línea de firma, a la derecha
    oy = -H / 2 + 0.0468              # justo encima de la línea
    for k, (x, y) in enumerate(rub_pts):
        sp.points[k].co = (ox + x * sx, oy + (120 - y) * sx, 0.0, 1.0)
    cu.materials.append(ink_mat)
    return cu

# ---------------------------------------------------------------- mesa
bpy.ops.mesh.primitive_plane_add(size=8, location=(0, 0, 0))
desk = bpy.context.active_object
desk.name = "Mesa"
desk.data.materials.append(desk_mat)

# ---------------------------------------------------------------- hojas
PATTERN_YAW = [-0.034, 0.047, -0.011]
PATTERN_OFF = [(0.0021, -0.0032), (-0.0038, 0.0019), (0.0029, 0.0041)]
STACK_X, STACK_Y = 0.0, 0.0

def slot_z(k, f):
    # altura de la hoja k en el fotograma f una vez posada (la pila se hunde)
    return Z_TOP + D * (k + F / C) - D * f / C

def ease_out(u, p):
    return 1.0 - (1.0 - u) ** p

def fall_pose(k, f):
    """Devuelve (loc, rot, bend, posada) para la hoja k en el fotograma f (f desde 0)."""
    m = k % 3
    yaw = PATTERN_YAW[m]
    ox, oy = PATTERN_OFF[m]
    land = Vector((STACK_X + ox, STACK_Y + oy, slot_z(k, f)))
    t = f - k * C
    if t >= F:
        return land, (0.0, 0.0, yaw), 0.0, True
    if t < -1:
        # aparcada muy lejos: ni se ve ni hace sombra
        return Vector((land.x + 50.0, land.y, 3.0)), (0.0, 0.0, yaw), 0.0, False
    u = max(0.0, t / F)
    ph = 0.7 + 1.9 * m
    damp = (1.0 - u)
    # arranca a 3 m, por encima de las luces, para que su sombra entre poco a poco
    # (si arrancara dentro del cono del flexo, la sombra aparecería de golpe)
    z = land.z + 0.62 * (1.0 - u) ** 1.7 + 2.4 * (1.0 - u) ** 8
    x = land.x + 0.085 * damp ** 1.15 * math.sin(2 * math.pi * 1.18 * u + ph) + 0.05 * damp ** 2
    y = land.y + 0.06 * damp ** 1.4 * math.cos(2 * math.pi * 0.82 * u + ph * 0.6) + 0.035 * damp ** 2
    rx = 0.42 * damp ** 1.25 * math.sin(2 * math.pi * 1.18 * u + ph + 0.4)
    ry = 0.30 * damp ** 1.25 * math.cos(2 * math.pi * 1.02 * u + ph)
    rz = yaw + 0.55 * damp ** 1.5 * math.sin(2 * math.pi * 0.55 * u + ph)
    bend = 0.46 * damp ** 1.2 * math.sin(2 * math.pi * 1.18 * u + ph + 1.1)
    return Vector((x, y, z)), (rx, ry, rz), bend, False

sheets = []
K_MIN = -26
# la hoja 3 solo existe para que el último fotograma sea idéntico al anterior al primero
for k in range(K_MIN, 4):
    # todas iguales: si las de arriba tuvieran otro sombreado, el bucle se notaría al cerrar
    me = sheet_mesh(f"hoja_{k}", k % 3, smooth=False)
    ob = bpy.data.objects.new(f"Hoja {k}", me)
    scene.collection.objects.link(ob)
    animated = k >= -1
    if animated:
        # el doblado va antes del grosor para que el canto siga la curva
        bend = ob.modifiers.new("Curva", "SIMPLE_DEFORM")
        bend.deform_method = "BEND"
        bend.deform_axis = "Y"
        bend.angle = 0.0
    sol = ob.modifiers.new("Grosor", "SOLIDIFY")
    sol.thickness = D * 0.92
    sol.offset = -1.0
    sol.material_offset_rim = 1
    sol.use_rim = True
    ob.rotation_mode = "XYZ"
    cu = rubrica_curve(f"rubrica_{k}")
    rb = bpy.data.objects.new(f"Rúbrica {k}", cu)
    scene.collection.objects.link(rb)
    rb.parent = ob
    rb.location = (0, 0, 0.00012)
    rb.scale = (1, 1, 0.22)          # tinta aplanada sobre el papel
    sheets.append((k, ob, rb, animated))

def sign_factor(k, f):
    t = f - k * C - F - SIGN_DELAY
    if t <= 0:
        return 0.0
    if t >= S:
        return 1.0
    u = t / S
    # pluma: arranque decidido, final que se frena
    return 0.5 - 0.5 * math.cos(math.pi * (u ** 0.85))

for frame in range(1, LOOP + 1):
    f = frame - 1
    for k, ob, rb, animated in sheets:
        if not animated:
            if frame == 1 or frame == LOOP:
                ob.location = (STACK_X + PATTERN_OFF[k % 3][0], STACK_Y + PATTERN_OFF[k % 3][1], slot_z(k, f))
                ob.rotation_euler = (0, 0, PATTERN_YAW[k % 3])
                ob.keyframe_insert("location", frame=frame)
                ob.keyframe_insert("rotation_euler", frame=frame)
                rb.data.bevel_factor_end = 1.0
                rb.data.keyframe_insert("bevel_factor_end", frame=frame)
            continue
        loc, rot, bendv, landed = fall_pose(k, f)
        ob.location = loc
        ob.rotation_euler = rot
        ob.keyframe_insert("location", frame=frame)
        ob.keyframe_insert("rotation_euler", frame=frame)
        mod = ob.modifiers.get("Curva")
        mod.angle = bendv
        mod.keyframe_insert("angle", frame=frame)
        fac = sign_factor(k, f)
        rb.data.bevel_factor_end = max(0.0, fac)
        rb.data.keyframe_insert("bevel_factor_end", frame=frame)
        hidden = fac <= 0.0005
        rb.hide_render = hidden
        rb.keyframe_insert("hide_render", frame=frame)

# interpolación lineal: cada fotograma ya está calculado
def linearize(id_data):
    ad = getattr(id_data, "animation_data", None)
    if not ad or not ad.action:
        return
    act = ad.action
    curves = []
    if hasattr(act, "fcurves"):
        try:
            curves = list(act.fcurves)
        except Exception:
            curves = []
    if not curves and hasattr(act, "layers"):
        for layer in act.layers:
            for strip in layer.strips:
                for bag in getattr(strip, "channelbags", []):
                    curves.extend(bag.fcurves)
    for fc in curves:
        for kp in fc.keyframe_points:
            kp.interpolation = "LINEAR"

for k, ob, rb, animated in sheets:
    linearize(ob)
    linearize(rb.data)
    linearize(rb)

# ---------------------------------------------------------------- luz
if VARIANT == "dark":
    # modo oscuro: un flexo sobre la pila, el resto de la mesa en penumbra
    bpy.ops.object.light_add(type="SPOT", location=(0.16, 0.30, 0.78))
    key = bpy.context.active_object
    key.data.spot_size = math.radians(46)
    key.data.spot_blend = 0.85
    key.data.shadow_soft_size = 0.09
    key.data.energy = KEY_POWER
    key.data.color = (1.0, 0.95, 0.88)
    key.rotation_euler = (Vector((0.01, -0.01, 0.0)) - key.location).to_track_quat("-Z", "Y").to_euler()
else:
    # modo claro: ventana grande y suave arriba a la izquierda
    bpy.ops.object.light_add(type="AREA", location=(-0.45, 0.55, 0.95))
    key = bpy.context.active_object
    key.data.shape = "DISK"
    key.data.size = 0.8
    key.data.energy = KEY_POWER
    key.data.color = (1.0, 0.99, 0.975)
    key.rotation_euler = (Vector((0.02, 0.0, 0.0)) - key.location).to_track_quat("-Z", "Y").to_euler()

# ---------------------------------------------------------------- cámara
cam_data = bpy.data.cameras.new("Cámara")
cam_data.lens = 52
cam_data.dof.use_dof = True
cam_data.dof.aperture_fstop = 5.6
cam = bpy.data.objects.new("Cámara", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
TARGET = Vector((-0.118, 0.012, 0.006))
BASE = Vector((-0.045, -0.66, 0.63))
focus = bpy.data.objects.new("Foco", None)
scene.collection.objects.link(focus)
focus.location = (0.0, 0.0, Z_TOP)
cam_data.dof.focus_object = focus

for frame in range(1, LOOP + 1):
    f = frame - 1
    a = 2 * math.pi * f / LOOP
    # deriva lenta y periódica: el bucle sigue siendo perfecto
    loc = BASE + Vector((0.018 * math.sin(a), 0.010 * math.sin(2 * a + 0.6), 0.008 * math.cos(a)))
    cam.location = loc
    cam.rotation_euler = (TARGET - loc).to_track_quat("-Z", "Y").to_euler()
    cam.keyframe_insert("location", frame=frame)
    cam.keyframe_insert("rotation_euler", frame=frame)
linearize(cam)

# ---------------------------------------------------------------- salida
os.makedirs(OUT, exist_ok=True)
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGB"
scene.render.image_settings.compression = 15

def lin(v):
    return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4

if MODE == "calib":
    scene.render.resolution_percentage = 50
    scene.frame_set(140)
    path = os.path.join(OUT, f"{VARIANT}_calib.png")
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    im = bpy.data.images.load(path)
    w, h = im.size
    px = np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4)
    def sample(nx, ny):
        x, y = int(nx * (w - 1)), int((1 - ny) * (h - 1))
        patch = px[max(0, y - 3):y + 4, max(0, x - 3):x + 4, :3].reshape(-1, 3).mean(axis=0)
        return tuple(int(round(c * 255)) for c in patch)
    from bpy_extras.object_utils import world_to_camera_view
    # un punto en blanco del papel (entre el texto y la firma) proyectado al encuadre
    blank = world_to_camera_view(scene, cam, Vector((-0.05, -0.055, Z_TOP)))
    pts = {
        "mesa_izq": (0.08, 0.5), "mesa_izq_arriba": (0.1, 0.12), "mesa_izq_abajo": (0.1, 0.9),
        "mesa_centro": (0.35, 0.5), "mesa_der_abajo": (0.97, 0.95), "mesa_der_arriba": (0.97, 0.05),
        "papel": (blank.x, 1 - blank.y),
    }
    for nm, (nx, ny) in pts.items():
        print("SAMPLE", nm, (round(nx, 2), round(ny, 2)), sample(nx, ny))
    print("MAX", tuple(int(round(c * 255)) for c in px[..., :3].reshape(-1, 3).max(axis=0)))
    sys.exit(0)

if MODE in ("test", "seam"):
    frs = (1, 40, 66, 80, 100, 140, 200, 288) if MODE == "test" else (286, 287, 288, 1, 2, 3, 96, 97, 98)
    for fr in frs:
        scene.frame_set(fr)
        scene.render.filepath = os.path.join(OUT, f"{VARIANT}_test_{fr:03d}.png")
        bpy.ops.render.render(write_still=True)
        print("RENDERED", scene.render.filepath)
elif MODE == "poster":
    fr = int(argv[3]) if len(argv) > 3 else 20
    scene.frame_set(fr)
    scene.render.filepath = os.path.join(OUT, f"{VARIANT}_poster_{fr:03d}.png")
    bpy.ops.render.render(write_still=True)
else:
    scene.render.filepath = os.path.join(OUT, f"{VARIANT}_")
    bpy.ops.render.render(animation=True)
    print("ANIMATION DONE")
