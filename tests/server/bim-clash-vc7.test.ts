// VC-7 (docs/74): kiểm xung đột giữa hai mô hình IFC theo hộp bao cấu kiện, tạo tồn tại hiện trường ghim trên mô hình.
// Dữ liệu trong tệp này đều là giả lập.
import { existsSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CLASH_DISCLAIMER, detectBoxClashes, extractIfcBoundingBoxes } from '../../app/server/src/bim/ifc-clash.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';

// Mô hình kết cấu giả lập (đơn vị mét):
// - #40 Dầm D1: hộp [0, 10] × [-0.5, 0.5] × [3, 4] (tâm X=5, Y=0, Z=3..4)
// - #41 Cột C1: hộp [0, 1] × [-0.5, 0.5] × [0, 3] (chạm mặt đáy dầm tại Z=3)
// - #42 Lỗ mở (IFCOPENINGELEMENT): nằm trong vùng dầm nhưng phải bị bỏ qua.
const IFC_STRUCT_M = `ISO-10303-21;
HEADER;
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
#1=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);
#2=IFCUNITASSIGNMENT((#1));
#5=IFCOWNERHISTORY($,$,$,.ADDED.,$,$,$,0);
#6=IFCCARTESIANPOINT((0.,0.,0.));
#7=IFCDIRECTION((0.,0.,1.));
#8=IFCDIRECTION((1.,0.,0.));
#9=IFCAXIS2PLACEMENT3D(#6,$,$);
#10=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#9,$);
#11=IFCLOCALPLACEMENT($,#9);
#12=IFCPROJECT('0000000000000000000001',#5,'Du an gia lap',$,$,$,$,(#10),#2);
#13=IFCBUILDINGSTOREY('0000000000000000000002',#5,'Tang 1',$,$,#11,$,$,.ELEMENT.,0.);
#20=IFCAXIS2PLACEMENT3D(#21,#7,#8);
#21=IFCCARTESIANPOINT((5.,0.,3.));
#22=IFCLOCALPLACEMENT(#11,#20);
#23=IFCCARTESIANPOINT((0.,0.));
#24=IFCAXIS2PLACEMENT2D(#23,$);
#25=IFCRECTANGLEPROFILEDEF(.AREA.,$,#24,10.,1.);
#26=IFCEXTRUDEDAREASOLID(#25,#9,#7,1.);
#27=IFCSHAPEREPRESENTATION(#10,'Body','SweptSolid',(#26));
#28=IFCPRODUCTDEFINITIONSHAPE($,$,(#27));
#40=IFCBEAM('1a1b2c3d4e5f6g7h8i9j0a',#5,'D\\X2\\1EA7\\X0\\m D1',$,$,#22,#28,'D1',.BEAM.);
#30=IFCCARTESIANPOINT((0.5,0.,0.));
#31=IFCAXIS2PLACEMENT3D(#30,#7,#8);
#32=IFCLOCALPLACEMENT(#11,#31);
#33=IFCRECTANGLEPROFILEDEF(.AREA.,$,#24,1.,1.);
#34=IFCEXTRUDEDAREASOLID(#33,#9,#7,3.);
#35=IFCSHAPEREPRESENTATION(#10,'Body','SweptSolid',(#34));
#36=IFCPRODUCTDEFINITIONSHAPE($,$,(#35));
#41=IFCCOLUMN('1a1b2c3d4e5f6g7h8i9j0b',#5,'Cot C1',$,$,#32,#36,'C1',.COLUMN.);
#42=IFCOPENINGELEMENT('1a1b2c3d4e5f6g7h8i9j0c',#5,'Lo mo gia lap',$,$,#22,#28,'LM1',.OPENING.);
ENDSEC;
END-ISO-10303-21;
`;

// Mô hình hạ tầng / đường ống giả lập (đơn vị MILIMÉT — kiểm tra quy đổi đơn vị sang mét):
// - #50 Ống thoát nước xuyên qua Dầm D1: tâm X=5000mm, Y=0, Z=3200..3800mm, bán kính 200mm -> hộp [4.8, 5.2] × [-0.2, 0.2] × [3.2, 3.8]
//   -> giao Dầm D1 với xâm nhập 400mm (0.4m × 0.4m × 0.6m), tâm (5, 0, 3.5)m!
// - #51 Ống cấp nước xuyên qua Cột C1: hộp [0.4, 0.8] × [-0.1, 0.1] × [1.0, 2.0] (dùng IFCBOUNDINGBOX)
//   -> giao Cột C1 với xâm nhập 200mm (0.4m × 0.2m × 1.0m), tâm (0.6, 0, 1.5)m!
// - #52 Ống nằm ngoài (không chạm gì): tâm X=20000mm -> [19.9, 20.1] × [-0.1, 0.1] × [0, 1]
// - #53 Ống chỉ chạm mặt trên Dầm D1 tại Z=4000mm (overlap Z = 0): KHÔNG được báo xung đột!
const IFC_MEP_MM = `ISO-10303-21;
HEADER;
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
#1=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);
#2=IFCUNITASSIGNMENT((#1));
#5=IFCOWNERHISTORY($,$,$,.ADDED.,$,$,$,0);
#6=IFCCARTESIANPOINT((0.,0.,0.));
#7=IFCDIRECTION((0.,0.,1.));
#8=IFCDIRECTION((1.,0.,0.));
#9=IFCAXIS2PLACEMENT3D(#6,$,$);
#10=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#9,$);
#11=IFCLOCALPLACEMENT($,#9);
#12=IFCCARTESIANPOINT((0.,0.));
#13=IFCAXIS2PLACEMENT2D(#12,$);
#20=IFCCARTESIANPOINT((5000.,0.,3200.));
#21=IFCAXIS2PLACEMENT3D(#20,#7,#8);
#22=IFCLOCALPLACEMENT(#11,#21);
#23=IFCCIRCLEPROFILEDEF(.AREA.,$,#13,200.);
#24=IFCEXTRUDEDAREASOLID(#23,#9,#7,600.);
#25=IFCSHAPEREPRESENTATION(#10,'Body','SweptSolid',(#24));
#26=IFCPRODUCTDEFINITIONSHAPE($,$,(#25));
#50=IFCPIPESEGMENT('2a1b2c3d4e5f6g7h8i9j0a',#5,'Ong thoat nuoc D400',$,$,#22,#26,'P1',.RIGIDSEGMENT.);
#30=IFCCARTESIANPOINT((400.,-100.,1000.));
#31=IFCBOUNDINGBOX(#30,400.,200.,1000.);
#32=IFCSHAPEREPRESENTATION(#10,'Box','BoundingBox',(#31));
#33=IFCPRODUCTDEFINITIONSHAPE($,$,(#32));
#51=IFCPIPESEGMENT('2a1b2c3d4e5f6g7h8i9j0b',#5,'Ong cap nuoc D200',$,$,#11,#33,'P2',.RIGIDSEGMENT.);
#40=IFCCARTESIANPOINT((19900.,-100.,0.));
#41=IFCBOUNDINGBOX(#40,200.,200.,1000.);
#42=IFCSHAPEREPRESENTATION(#10,'Box','BoundingBox',(#41));
#43=IFCPRODUCTDEFINITIONSHAPE($,$,(#42));
#52=IFCPIPESEGMENT('2a1b2c3d4e5f6g7h8i9j0c',#5,'Ong ngoai pham vi',$,$,#11,#43,'P3',.RIGIDSEGMENT.);
#44=IFCCARTESIANPOINT((4000.,-200.,4000.));
#45=IFCBOUNDINGBOX(#44,1000.,400.,500.);
#46=IFCSHAPEREPRESENTATION(#10,'Box','BoundingBox',(#45));
#47=IFCPRODUCTDEFINITIONSHAPE($,$,(#46));
#53=IFCPIPESEGMENT('2a1b2c3d4e5f6g7h8i9j0d',#5,'Ong cham mat tren dam',$,$,#11,#47,'P4',.RIGIDSEGMENT.);
ENDSEC;
END-ISO-10303-21;
`;

describe('VC-7: đọc hộp bao cấu kiện và kiểm xung đột (hàm thuần)', () => {
  it('đọc đúng hộp bao theo mét, quy đổi đơn vị milimét, bỏ qua không gian và lỗ mở', () => {
    const struct = extractIfcBoundingBoxes(IFC_STRUCT_M);
    expect(struct.unitScaleToM).toBe(1);
    expect(struct.boxes).toHaveLength(2);
    expect(struct.boxes.map((b) => b.expressId)).toEqual([40, 41]);
    expect(struct.boxes[0]!.name).toBe('Dầm D1');
    expect(struct.boxes[0]!.box).toEqual({ minX: 0, minY: -0.5, minZ: 3, maxX: 10, maxY: 0.5, maxZ: 4 });

    const mep = extractIfcBoundingBoxes(IFC_MEP_MM);
    expect(mep.unitScaleToM).toBe(0.001);
    expect(mep.boxes).toHaveLength(4);
    expect(mep.boxes[0]!.box.minX).toBeCloseTo(4.8, 6);
    expect(mep.boxes[0]!.box.maxX).toBeCloseTo(5.2, 6);
    expect(mep.boxes[0]!.box.minZ).toBeCloseTo(3.2, 6);
    expect(mep.boxes[0]!.box.maxZ).toBeCloseTo(3.8, 6);
  });

  it('phát hiện đúng cặp cấu kiện chồng nhau, bỏ qua cặp chỉ chạm mặt, tôn trọng dung sai và giới hạn', () => {
    const a = extractIfcBoundingBoxes(IFC_STRUCT_M).boxes;
    const b = extractIfcBoundingBoxes(IFC_MEP_MM).boxes;

    const all = detectBoxClashes(a, b, { toleranceMm: 0 });
    expect(all.truncated).toBe(false);
    expect(all.clashes).toHaveLength(2);
    // Sắp xếp độ xâm nhập giảm dần: Dầm D1 ↔ Ống thoát nước (400 mm) trước Cột C1 ↔ Ống cấp nước (200 mm)
    expect(all.clashes[0]).toMatchObject({
      expressIdA: 40,
      nameA: 'Dầm D1',
      expressIdB: 50,
      nameB: 'Ong thoat nuoc D400',
      penetrationMm: 400,
      overlapXMm: 400,
      overlapYMm: 400,
      overlapZMm: 600,
      centerXM: 5,
      centerYM: 0,
      centerZM: 3.5,
    });
    expect(all.clashes[1]).toMatchObject({
      expressIdA: 41,
      expressIdB: 51,
      penetrationMm: 200,
      centerXM: 0.6,
      centerYM: 0,
      centerZM: 1.5,
    });

    // Dung sai 250 mm: loại bỏ cặp 200 mm, chỉ giữ cặp 400 mm
    const tol = detectBoxClashes(a, b, { toleranceMm: 250 });
    expect(tol.clashes).toHaveLength(1);
    expect(tol.clashes[0]!.expressIdA).toBe(40);

    // Giới hạn 1 kết quả -> bật cờ truncated
    const capped = detectBoxClashes(a, b, { toleranceMm: 0, limit: 1 });
    expect(capped.truncated).toBe(true);
    expect(capped.clashes).toHaveLength(1);
  });

  it('đọc được hộp bao cho cấu kiện IFCSWEPTDISKSOLID (ống dọc đường gấp khúc) và IFCMAPPEDITEM', () => {
    const ifcSwept = `ISO-10303-21;
DATA;
#1=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);
#2=IFCUNITASSIGNMENT((#1));
#6=IFCCARTESIANPOINT((0.,0.,0.));
#9=IFCAXIS2PLACEMENT3D(#6,$,$);
#10=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#9,$);
#11=IFCLOCALPLACEMENT($,#9);
#20=IFCCARTESIANPOINT((2.,0.,3.5));
#21=IFCCARTESIANPOINT((8.,0.,3.5));
#22=IFCPOLYLINE((#20,#21));
#23=IFCSWEPTDISKSOLID(#22,0.15,$,$,$);
#24=IFCSHAPEREPRESENTATION(#10,'Body','SweptSolid',(#23));
#25=IFCREPRESENTATIONMAP(#9,#24);
#26=IFCCARTESIANTRANSFORMATIONOPERATOR3D($,$,#6,1.,$);
#27=IFCMAPPEDITEM(#25,#26);
#28=IFCSHAPEREPRESENTATION(#10,'Body','MappedRepresentation',(#27));
#29=IFCPRODUCTDEFINITIONSHAPE($,$,(#28));
#60=IFCPIPESEGMENT('3a1b2c3d4e5f6g7h8i9j0a',#5,'Ong tuyen ngang',$,$,#11,#29,'P9',.RIGIDSEGMENT.);
ENDSEC;
END-ISO-10303-21;`;
    const pipes = extractIfcBoundingBoxes(ifcSwept).boxes;
    expect(pipes).toHaveLength(1);
    expect(pipes[0]!.box.minX).toBeCloseTo(1.85, 5);
    expect(pipes[0]!.box.maxX).toBeCloseTo(8.15, 5);
    expect(pipes[0]!.box.minZ).toBeCloseTo(3.35, 5);
    expect(pipes[0]!.box.maxZ).toBeCloseTo(3.65, 5);
    const struct = extractIfcBoundingBoxes(IFC_STRUCT_M).boxes;
    const clashes = detectBoxClashes(struct, pipes).clashes;
    expect(clashes).toHaveLength(1);
    expect(clashes[0]!.expressIdA).toBe(40);
    expect(clashes[0]!.expressIdB).toBe(60);
  });

  it('đọc được toàn bộ 32 cấu kiện của tệp cầu mẫu giả lập nếu tệp tồn tại trong kho', () => {
    const sampleUrl = new URL('../../data/gia-lap/mau-bim-360/cau-mau-3-nhip-gia-lap.ifc', import.meta.url);
    if (!existsSync(sampleUrl)) return;
    const parsed = extractIfcBoundingBoxes(readFileSync(sampleUrl, 'utf8'));
    expect(parsed.boxes.length).toBe(32);
  });
});

describe.skipIf(!hasDatabase)('VC-7: kiểm xung đột mô hình IFC và tạo tồn tại ghim (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let engineer: TestUser;
  let viewer: TestUser;
  let outsider: TestUser;
  let structModelId: string;
  let mepModelId: string;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án kiểm xung đột BIM giả lập');
    otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập');
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    viewer = await createUser(t.prisma, [{ role: 'THU_KHO', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: otherProjectId }]);

    const m1 = (await api(t.app, engineer).upload(`/du-an/${projectId}/mo-hinh`, Buffer.from(IFC_STRUCT_M), 'ket-cau.ifc', { ten: 'Kết cấu giả lập' }).expect(201)).body;
    const m2 = (await api(t.app, engineer).upload(`/du-an/${projectId}/mo-hinh`, Buffer.from(IFC_MEP_MM), 'duong-ong.ifc', { ten: 'Đường ống giả lập' }).expect(201)).body;
    structModelId = m1.id;
    mepModelId = m2.id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('chạy kiểm xung đột, tạo tồn tại ghim lên cả hai mô hình, chống trùng, bỏ qua / mở lại và tạo hàng loạt', async () => {
    // Không cho chọn cùng một mô hình
    await api(t.app, engineer).post(`/du-an/${projectId}/mo-hinh/kiem-xung-dot`, { moHinhAId: structModelId, moHinhBId: structModelId }).expect(400);
    // Người không có quyền lập bản vẽ / mở tồn tại bị chặn
    await api(t.app, viewer).post(`/du-an/${projectId}/mo-hinh/kiem-xung-dot`, { moHinhAId: structModelId, moHinhBId: mepModelId }).expect(403);

    // Chạy kiểm xung đột
    const run = (
      await api(t.app, engineer)
        .post(`/du-an/${projectId}/mo-hinh/kiem-xung-dot`, { moHinhAId: structModelId, moHinhBId: mepModelId, dungSaiMm: 0, ghiChu: 'Kiểm kết cấu - đường ống (giả lập)' })
        .expect(201)
    ).body;
    expect(run.soHopBaoA).toBe(2);
    expect(run.soHopBaoB).toBe(4);
    expect(run.soXungDot).toBe(2);
    expect(run.luuY).toBe(CLASH_DISCLAIMER);
    expect(run.xungDot).toHaveLength(2);
    expect(run.demTrangThai).toEqual({ choXem: 2, daTaoTonTai: 0, boQua: 0 });

    // Danh sách lượt kiểm hiện đủ
    const runs = (await api(t.app, engineer).get(`/du-an/${projectId}/mo-hinh/xung-dot`).expect(200)).body;
    expect(runs.some((r: { id: string }) => r.id === run.id)).toBe(true);

    // Người dự án khác không xem được lượt kiểm và không tạo tồn tại được
    await api(t.app, outsider).get(`/luot-xung-dot-bim/${run.id}`).expect(404);
    await api(t.app, outsider).post(`/xung-dot-bim/${(run.xungDot[0] as { id: string }).id}/tao-ton-tai`, { nguoiChiuTrachNhiem: 'Tổ giả lập', hanSua: '2026-12-25' }).expect(404);
    // Người trong dự án nhưng không có quyền TON_TAI_MO bị chặn
    await api(t.app, viewer).post(`/xung-dot-bim/${(run.xungDot[0] as { id: string }).id}/tao-ton-tai`, { nguoiChiuTrachNhiem: 'Tổ giả lập', hanSua: '2026-12-25' }).expect(403);

    const clash1 = run.xungDot[0] as { id: string; cauKienA: { expressId: number }; cauKienB: { expressId: number } };
    const clash2 = run.xungDot[1] as { id: string };

    // Tạo tồn tại từ xung đột #1 -> sinh SiteIssue (XUNG_DOT_BIM) và 2 BimPin trên hai mô hình
    const created1 = (
      await api(t.app, engineer)
        .post(`/xung-dot-bim/${clash1.id}/tao-ton-tai`, {
          loai: 'CHAT_LUONG',
          mucDo: 'NGHIEM_TRONG',
          nguoiChiuTrachNhiem: 'Tổ thiết kế MEP giả lập',
          hanSua: '2026-12-25',
        })
        .expect(201)
    ).body;
    expect(created1.trangThai).toBe('DA_TAO_TON_TAI');
    expect(created1.tonTai.so).toMatch(/^TT-\d{4}$/);
    expect(created1.ghimA.moHinhId).toBe(structModelId);
    expect(created1.ghimA.expressId).toBe(clash1.cauKienA.expressId);
    expect(created1.ghimB.moHinhId).toBe(mepModelId);
    expect(created1.ghimB.expressId).toBe(clash1.cauKienB.expressId);

    // Không cho tạo trùng tồn tại từ cùng một xung đột
    await api(t.app, engineer)
      .post(`/xung-dot-bim/${clash1.id}/tao-ton-tai`, { nguoiChiuTrachNhiem: 'Tổ giả lập', hanSua: '2026-12-25' })
      .expect(409);

    // Kiểm tra SiteIssue trong DB có sourceType = XUNG_DOT_BIM và ghim hiện trên cả hai mô hình
    const issueRow = await t.prisma.siteIssue.findUnique({ where: { id: created1.tonTai.id } });
    expect(issueRow?.sourceType).toBe('XUNG_DOT_BIM');
    expect(issueRow?.sourceId).toBe(clash1.id);

    const detailA = (await api(t.app, engineer).get(`/mo-hinh/${structModelId}`).expect(200)).body;
    const detailB = (await api(t.app, engineer).get(`/mo-hinh/${mepModelId}`).expect(200)).body;
    expect(detailA.ghim.some((g: { tonTaiId: string; expressId: number }) => g.tonTaiId === created1.tonTai.id && g.expressId === 40)).toBe(true);
    expect(detailB.ghim.some((g: { tonTaiId: string; expressId: number }) => g.tonTaiId === created1.tonTai.id && g.expressId === 50)).toBe(true);

    // Xung đột #2: bỏ qua có lý do -> mở lại -> tạo hàng loạt
    const ignored = (await api(t.app, engineer).post(`/xung-dot-bim/${clash2.id}/bo-qua`, { lyDo: 'Kiểm tra lại bản vẽ chi tiết (giả lập)' }).expect(201)).body;
    expect(ignored.trangThai).toBe('BO_QUA');
    expect(ignored.lyDoBoQua).toBe('Kiểm tra lại bản vẽ chi tiết (giả lập)');

    const reopened = (await api(t.app, engineer).post(`/xung-dot-bim/${clash2.id}/mo-lai`, {}).expect(201)).body;
    expect(reopened.trangThai).toBe('CHO_XEM');

    // Tạo hàng loạt (gửi cả hai mã: #1 đã tạo sẽ bị bỏ qua, #2 được tạo mới)
    const batch = (
      await api(t.app, engineer)
        .post(`/luot-xung-dot-bim/${run.id}/tao-ton-tai-hang-loat`, {
          xungDotIds: [clash1.id, clash2.id],
          nguoiChiuTrachNhiem: 'Nhà thầu cơ điện giả lập',
          hanSua: '2026-12-28',
        })
        .expect(201)
    ).body;
    expect(batch.daTao).toBe(1);
    expect(batch.boQua).toBe(1);
    expect(batch.danhSach[0].xungDotId).toBe(clash2.id);

    // Chi tiết lượt kiểm sau khi xử lý đủ cả 2
    const after = (await api(t.app, engineer).get(`/luot-xung-dot-bim/${run.id}`).expect(200)).body;
    expect(after.demTrangThai).toEqual({ choXem: 0, daTaoTonTai: 2, boQua: 0 });
    expect(after.xungDot.every((x: { tonTai: { so: string } | null }) => Boolean(x.tonTai?.so))).toBe(true);
  });
});
