# Sinh mô hình IFC4 mẫu (giả lập): cầu dầm 3 nhịp 38 m, mỗi thực thể một dòng.
import uuid, math
CH = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$"
def gid(seed):
    n = uuid.uuid5(uuid.NAMESPACE_URL, 'xaylap368-mau/' + seed).int
    d = []
    for _ in range(22):
        d.append(CH[n % 64]); n //= 64
    return ''.join(reversed(d))
def s(text):
    out = []
    for ch in text:
        if ch == "'": out.append("''")
        elif ch == '\\': out.append('\\\\')
        elif ord(ch) < 128: out.append(ch)
        else: out.append('\\X2\\%04X\\X0\\' % ord(ch))
    return "'" + ''.join(out).replace('\\X0\\\\X2\\', '') + "'"
L = []
def e(txt):
    L.append(txt); return '#%d' % len(L)
def f(x): return ('%.4f' % x).rstrip('0').rstrip('.') + ('.' if '.' not in ('%.4f' % x).rstrip('0').rstrip('.') else '')
def pt(x, y, z): return e('IFCCARTESIANPOINT((%s,%s,%s))' % (f(x), f(y), f(z)))
org = e('IFCORGANIZATION($,%s,$,$,$)' % s('Xây lắp 368 (giả lập)'))
per = e("IFCPERSON($,%s,%s,$,$,$,$,$)" % (s('Giả lập'), s('Kỹ sư')))
pao = e('IFCPERSONANDORGANIZATION(%s,%s,$)' % (per, org))
app = e("IFCAPPLICATION(%s,'1.0',%s,'xaylap368-mau')" % (org, s('Bộ sinh mẫu Xây lắp 368')))
oh = e('IFCOWNERHISTORY(%s,%s,$,.ADDED.,$,$,$,1796875200)' % (pao, app))
o = pt(0, 0, 0)
zdir = e('IFCDIRECTION((0.,0.,1.))'); xdir = e('IFCDIRECTION((1.,0.,0.))')
ax0 = e('IFCAXIS2PLACEMENT3D(%s,$,$)' % o)
ctx = e("IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,%s,$)" % ax0)
u1 = e('IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)'); u2 = e('IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)')
u3 = e('IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)'); u4 = e('IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)')
ua = e('IFCUNITASSIGNMENT((%s,%s,%s,%s))' % (u1, u2, u3, u4))
proj = e("IFCPROJECT('%s',%s,%s,%s,$,$,$,(%s),%s)" % (gid('project'), oh, s('GL-CAU-01 Cầu mẫu 3 nhịp (giả lập)'), s('Mô hình mẫu để thử chức năng BIM, không phải hồ sơ thiết kế'), ctx, ua))
lp_site = e('IFCLOCALPLACEMENT($,%s)' % ax0)
site = e("IFCSITE('%s',%s,%s,$,$,%s,$,$,.ELEMENT.,$,$,$,$,$)" % (gid('site'), oh, s('Công trường cầu mẫu'), lp_site))
lp_b = e('IFCLOCALPLACEMENT(%s,%s)' % (lp_site, ax0))
bld = e("IFCBUILDING('%s',%s,%s,$,$,%s,$,$,.ELEMENT.,$,$,$)" % (gid('bridge'), oh, s('Cầu dầm 3 nhịp L=3x38 m'), lp_b))
lp_s1 = e('IFCLOCALPLACEMENT(%s,%s)' % (lp_b, ax0)); lp_s2 = e('IFCLOCALPLACEMENT(%s,%s)' % (lp_b, ax0))
st1 = e("IFCBUILDINGSTOREY('%s',%s,%s,$,$,%s,$,$,.ELEMENT.,0.)" % (gid('st1'), oh, s('Mố, trụ (kết cấu phần dưới)'), lp_s1))
st2 = e("IFCBUILDINGSTOREY('%s',%s,%s,$,$,%s,$,$,.ELEMENT.,9.5)" % (gid('st2'), oh, s('Kết cấu nhịp (phần trên)'), lp_s2))
e("IFCRELAGGREGATES('%s',%s,$,$,%s,(%s))" % (gid('r1'), oh, proj, site))
e("IFCRELAGGREGATES('%s',%s,$,$,%s,(%s))" % (gid('r2'), oh, site, bld))
e("IFCRELAGGREGATES('%s',%s,$,$,%s,(%s,%s))" % (gid('r3'), oh, bld, st1, st2))
styles = {}
def style(name, rgb):
    if name in styles: return styles[name]
    c = e('IFCCOLOURRGB($,%s,%s,%s)' % tuple(f(v) for v in rgb))
    sh = e('IFCSURFACESTYLESHADING(%s,0.)' % c)
    styles[name] = e('IFCSURFACESTYLE(%s,.BOTH.,(%s))' % (s(name), sh)); return styles[name]
groups = {st1: [], st2: []}
def element(kind, seed, name, tag, cx, cy, z0, dx, dy, dz, rgb, storey, predefined, objtype='$'):
    lp = storey_lp[storey]
    ap = e('IFCAXIS2PLACEMENT3D(%s,%s,%s)' % (pt(cx, cy, z0), zdir, xdir))
    place = e('IFCLOCALPLACEMENT(%s,%s)' % (lp, ap))
    p2 = e('IFCAXIS2PLACEMENT2D(%s,$)' % e('IFCCARTESIANPOINT((0.,0.))'))
    prof = e("IFCRECTANGLEPROFILEDEF(.AREA.,$,%s,%s,%s)" % (p2, f(dx), f(dy)))
    solid = e('IFCEXTRUDEDAREASOLID(%s,%s,%s,%s)' % (prof, ax0, zdir, f(dz)))
    e('IFCSTYLEDITEM(%s,(%s),$)' % (solid, style(kind, rgb)))
    rep = e("IFCSHAPEREPRESENTATION(%s,'Body','SweptSolid',(%s))" % (ctx, solid))
    pds = e('IFCPRODUCTDEFINITIONSHAPE($,$,(%s))' % rep)
    ref = e("IFC%s('%s',%s,%s,%s,%s,%s,%s,'%s',%s)" % (kind, gid(seed), oh, s(name), s('Thể tích bê tông khoảng %.1f m3' % (dx * dy * dz)), objtype, place, pds, tag, predefined))
    groups[storey].append(ref)
storey_lp = {st1: lp_s1, st2: lp_s2}
BETONG = (0.72, 0.72, 0.70); MONG = (0.58, 0.57, 0.55); DAM = (0.82, 0.80, 0.76); MAT = (0.42, 0.43, 0.45); LANCAN = (0.85, 0.47, 0.18)
for i, x in enumerate((0.0, 114.0)):
    ten = 'M%d' % (i + 1)
    element('BUILDINGELEMENTPROXY', 'mo' + ten, 'Mố %s' % ten, ten, x, 0, -2, 3.0, 12.0, 11.5, BETONG, st1, '.ELEMENT.', s('Mố cầu'))
for i, x in enumerate((38.0, 76.0)):
    ten = 'T%d' % (i + 1)
    element('FOOTING', 'be' + ten, 'Bệ móng trụ %s' % ten, ten + '-BM', x, 0, -2, 6.0, 10.0, 2.0, MONG, st1, '.PAD_FOOTING.')
    element('COLUMN', 'than' + ten, 'Thân trụ %s' % ten, ten + '-TT', x, 0, 0, 1.8, 4.0, 8.0, BETONG, st1, '.COLUMN.')
    element('BEAM', 'xa' + ten, 'Xà mũ trụ %s' % ten, ten + '-XM', x, 0, 8.0, 2.2, 12.0, 1.5, BETONG, st1, '.BEAM.')
for n in range(3):
    x0 = 38.0 * n; cx = x0 + 19.0
    for k, y in enumerate((-4.8, -2.4, 0.0, 2.4, 4.8)):
        element('BEAM', 'dam%d-%d' % (n, k), 'Dầm Super-T nhịp %d dầm %d' % (n + 1, k + 1), 'N%d-D%d' % (n + 1, k + 1), cx, y, 9.5, 37.4, 0.9, 1.75, DAM, st2, '.BEAM.')
    element('SLAB', 'ban%d' % n, 'Bản mặt cầu nhịp %d' % (n + 1), 'N%d-BMC' % (n + 1), cx, 0, 11.25, 37.6, 12.0, 0.2, MAT, st2, '.FLOOR.')
    for side, y in (('trái', -5.85), ('phải', 5.85)):
        element('RAILING', 'lc%d%s' % (n, side), 'Lan can nhịp %d bên %s' % (n + 1, side), 'N%d-LC-%s' % (n + 1, 'T' if side == 'trái' else 'P'), cx, y, 11.45, 37.6, 0.3, 1.0, LANCAN, st2, '.GUARDRAIL.')
for st, refs in groups.items():
    e("IFCRELCONTAINEDINSPATIALSTRUCTURE('%s',%s,$,$,(%s),%s)" % (gid('c' + st), oh, ','.join(refs), st))
head = """ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [ReferenceView_V1.2]'),'2;1');
FILE_NAME('cau-mau-3-nhip-gia-lap.ifc','2026-12-10T12:00:00',('Xay lap 368 - du lieu gia lap'),('Xay lap 368'),'','xaylap368 bo sinh mau','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
"""
body = '\n'.join('#%d=%s;' % (i + 1, t) for i, t in enumerate(L))
open('/home/claude/mau-bim-360/cau-mau-3-nhip-gia-lap.ifc', 'w', encoding='ascii').write(head + body + '\nENDSEC;\nEND-ISO-10303-21;\n')
print(len(L), 'dòng,', sum(len(v) for v in groups.values()), 'phần tử')
