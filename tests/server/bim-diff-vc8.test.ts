// VC-8 (docs/74): so sánh hai phiên bản mô hình IFC. Hai bản mô hình giả lập viết tay (đơn vị mét).
// Bản 1: dầm D1 dài 10 m (thể tích 10 m³, mác B25), cột C1 tại X 0..1, tường W1.
// Bản 2: dầm D1 dài 12 m (thể tích 12 m³, mác B30), cột C1 dời sang X 0,5..1,5, tường W1 bị bỏ, thêm sàn S1; cột C1 đổi tên.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { diffIfcModels, readIfcProperties, stepValueText } from '../../app/server/src/bim/ifc-diff.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';

function ifc(v: 1 | 2): string {
  const beamLen = v === 1 ? 10 : 12;
  const colX = v === 1 ? 0.5 : 1.0;
  const lines = [
    "#1=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);",
    "#3=IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.);",
    '#2=IFCUNITASSIGNMENT((#1,#3));',
    '#5=IFCOWNERHISTORY($,$,$,.ADDED.,$,$,$,0);',
    '#6=IFCCARTESIANPOINT((0.,0.,0.));',
    '#7=IFCDIRECTION((0.,0.,1.));',
    '#8=IFCDIRECTION((1.,0.,0.));',
    '#9=IFCAXIS2PLACEMENT3D(#6,$,$);',
    "#10=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#9,$);",
    '#11=IFCLOCALPLACEMENT($,#9);',
    "#12=IFCPROJECT('0000000000000000000001',#5,'Du an gia lap',$,$,$,$,(#10),#2);",
    '#23=IFCCARTESIANPOINT((0.,0.));',
    '#24=IFCAXIS2PLACEMENT2D(#23,$);',
    // Dầm D1: tâm X = dài/2
    `#21=IFCCARTESIANPOINT((${beamLen / 2}.,0.,3.));`,
    '#20=IFCAXIS2PLACEMENT3D(#21,#7,#8);',
    '#22=IFCLOCALPLACEMENT(#11,#20);',
    `#25=IFCRECTANGLEPROFILEDEF(.AREA.,$,#24,${beamLen}.,1.);`,
    '#26=IFCEXTRUDEDAREASOLID(#25,#9,#7,1.);',
    "#27=IFCSHAPEREPRESENTATION(#10,'Body','SweptSolid',(#26));",
    '#28=IFCPRODUCTDEFINITIONSHAPE($,$,(#27));',
    "#40=IFCBEAM('1a1b2c3d4e5f6g7h8i9j0a',#5,'D\\X2\\1EA7\\X0\\m D1',$,$,#22,#28,'D1',.BEAM.);",
    // Cột C1
    `#30=IFCCARTESIANPOINT((${colX},0.,0.));`,
    '#31=IFCAXIS2PLACEMENT3D(#30,#7,#8);',
    '#32=IFCLOCALPLACEMENT(#11,#31);',
    '#33=IFCRECTANGLEPROFILEDEF(.AREA.,$,#24,1.,1.);',
    '#34=IFCEXTRUDEDAREASOLID(#33,#9,#7,3.);',
    "#35=IFCSHAPEREPRESENTATION(#10,'Body','SweptSolid',(#34));",
    '#36=IFCPRODUCTDEFINITIONSHAPE($,$,(#35));',
    `#41=IFCCOLUMN('1a1b2c3d4e5f6g7h8i9j0b',#5,'${v === 1 ? 'Cot C1' : 'Cot C1 (sua)'}',$,$,#32,#36,'C1',.COLUMN.);`,
    // Khối lượng và thuộc tính của dầm
    `#60=IFCQUANTITYVOLUME('NetVolume',$,$,${beamLen}.,$);`,
    "#61=IFCELEMENTQUANTITY('6a1b2c3d4e5f6g7h8i9j0k',#5,'Qto_BeamBaseQuantities',$,$,(#60));",
    "#62=IFCRELDEFINESBYPROPERTIES('6a1b2c3d4e5f6g7h8i9j0m',#5,$,$,(#40),#61);",
    `#63=IFCPROPERTYSINGLEVALUE('M\\X2\\00E1\\X0\\c b\\X2\\00EA\\X0\\ t\\X2\\00F4\\X0\\ng',$,IFCLABEL('${v === 1 ? 'B25' : 'B30'}'),$);`,
    "#64=IFCPROPERTYSINGLEVALUE('LoadBearing',$,IFCBOOLEAN(.T.),$);",
    "#65=IFCPROPERTYSET('6a1b2c3d4e5f6g7h8i9j0n',#5,'Pset_BeamCommon',$,(#63,#64));",
    "#66=IFCRELDEFINESBYPROPERTIES('6a1b2c3d4e5f6g7h8i9j0p',#5,$,$,(#40),#65);",
  ];
  if (v === 1) {
    lines.push(
      '#70=IFCCARTESIANPOINT((20.,0.,0.));',
      '#71=IFCAXIS2PLACEMENT3D(#70,#7,#8);',
      '#72=IFCLOCALPLACEMENT(#11,#71);',
      '#73=IFCRECTANGLEPROFILEDEF(.AREA.,$,#24,4.,0.2);',
      '#74=IFCEXTRUDEDAREASOLID(#73,#9,#7,3.);',
      "#75=IFCSHAPEREPRESENTATION(#10,'Body','SweptSolid',(#74));",
      '#76=IFCPRODUCTDEFINITIONSHAPE($,$,(#75));',
      "#77=IFCWALL('1a1b2c3d4e5f6g7h8i9j0c',#5,'Tuong W1',$,$,#72,#76,'W1',.STANDARD.);",
    );
  } else {
    lines.push(
      '#80=IFCCARTESIANPOINT((6.,5.,4.));',
      '#81=IFCAXIS2PLACEMENT3D(#80,#7,#8);',
      '#82=IFCLOCALPLACEMENT(#11,#81);',
      '#83=IFCRECTANGLEPROFILEDEF(.AREA.,$,#24,12.,10.);',
      '#84=IFCEXTRUDEDAREASOLID(#83,#9,#7,0.2);',
      "#85=IFCSHAPEREPRESENTATION(#10,'Body','SweptSolid',(#84));",
      '#86=IFCPRODUCTDEFINITIONSHAPE($,$,(#85));',
      "#87=IFCSLAB('1a1b2c3d4e5f6g7h8i9j0d',#5,'San S1',$,$,#82,#86,'S1',.FLOOR.);",
    );
  }
  return `ISO-10303-21;\nHEADER;\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n${lines.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`;
}

describe('VC-8: so sánh hai phiên bản IFC (không cần cơ sở dữ liệu)', () => {
  it('giá trị thuộc tính STEP đọc thành chữ', () => {
    expect(stepValueText("IFCLABEL('B25')")).toBe('B25');
    expect(stepValueText('IFCBOOLEAN(.T.)')).toBe('Có');
    expect(stepValueText('IFCREAL(2.5)')).toBe('2.5');
    expect(stepValueText('$')).toBeNull();
    const props = readIfcProperties(ifc(1));
    expect(Object.fromEntries(props.get(40)!)).toEqual({ 'Pset_BeamCommon.Mác bê tông': 'B25', 'Pset_BeamCommon.LoadBearing': 'Có' });
  });

  it('thêm sàn S1, bớt tường W1; dầm đổi kích thước, khối lượng, thuộc tính; cột dời và đổi tên', () => {
    const r = diffIfcModels(ifc(1), ifc(2));
    expect(r.tong).toEqual({ them: 1, bot: 1, doi: 2, khongDoi: 0, truoc: 3, sau: 3 });
    expect(r.them.map((e) => [e.loaiIfc, e.ten])).toEqual([['IFCSLAB', 'San S1']]);
    expect(r.bot.map((e) => [e.loaiIfc, e.ten])).toEqual([['IFCWALL', 'Tuong W1']]);
    const beam = r.doi.find((e) => e.loaiIfc === 'IFCBEAM')!;
    expect(beam.ten).toBe('Dầm D1');
    expect(beam.thayDoi).toEqual([
      { loai: 'KICH_THUOC', muc: 'Hộp bao', truoc: '10000 × 1000 × 1000 mm', sau: '12000 × 1000 × 1000 mm' },
      { loai: 'VI_TRI', muc: 'Tâm hộp bao', truoc: null, sau: 'dời 1.000 mm' },
      { loai: 'KHOI_LUONG', muc: 'NetVolume', truoc: '10 m³', sau: '12 m³' },
      { loai: 'THUOC_TINH', muc: 'Pset_BeamCommon.Mác bê tông', truoc: 'B25', sau: 'B30' },
    ]);
    const col = r.doi.find((e) => e.loaiIfc === 'IFCCOLUMN')!;
    expect(col.thayDoi).toEqual([
      { loai: 'TEN', muc: null, truoc: 'Cot C1', sau: 'Cot C1 (sua)' },
      { loai: 'VI_TRI', muc: 'Tâm hộp bao', truoc: null, sau: 'dời 500 mm' },
    ]);
    expect(r.cat).toBe(false);
  });

  it('cùng một bản: không có gì đổi; lệch dưới dung sai không tính; danh sách cắt ở giới hạn thì báo cắt', () => {
    expect(diffIfcModels(ifc(1), ifc(1)).tong).toEqual({ them: 0, bot: 0, doi: 0, khongDoi: 3, truoc: 3, sau: 3 });
    const loose = diffIfcModels(ifc(1), ifc(2), { toleranceMm: 600 });
    expect(loose.doi.find((e) => e.loaiIfc === 'IFCCOLUMN')!.thayDoi.map((c) => c.loai)).toEqual(['TEN']);
    const cut = diffIfcModels(ifc(1), ifc(2), { listLimit: 1 });
    expect(cut.doi).toHaveLength(1);
    expect(cut.tong.doi).toBe(2);
    expect(cut.cat).toBe(true);
  });
});

describe.skipIf(!hasDatabase)('VC-8: API so sánh phiên bản mô hình (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProject: string;
  let engineer: TestUser;
  let outsider: TestUser;
  let v1: string;
  let v2: string;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án so sánh mô hình giả lập');
    otherProject = await createProject(t.prisma, 'Dự án khác giả lập');
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: otherProject }]);
    v1 = (await api(t.app, engineer).upload(`/du-an/${projectId}/mo-hinh`, Buffer.from(ifc(1)), 'ket-cau.ifc', { ten: 'Kết cấu giả lập' }).expect(201)).body.id;
    v2 = (await api(t.app, engineer).upload(`/du-an/${projectId}/mo-hinh`, Buffer.from(ifc(2)), 'ket-cau-b2.ifc', { ten: 'Kết cấu giả lập', thayChoId: v1 }).expect(201)).body.id;
  });
  afterAll(async () => {
    await t?.close();
  });

  it('không ghi bản so: lấy bản liền trước trong chuỗi; kết quả đủ thêm, bớt, đổi và ghi chú', async () => {
    const r = (await api(t.app, engineer).get(`/mo-hinh/${v2}/so-sanh`).expect(200)).body;
    expect(r.banTruoc).toMatchObject({ id: v1, thuTu: 1 });
    expect(r.banSau).toMatchObject({ id: v2, thuTu: 2 });
    expect(r.tong).toMatchObject({ them: 1, bot: 1, doi: 2 });
    expect(r.ghiChu).toContain('thuyết minh thay đổi');
  });

  it('bản đầu chưa có bản trước: báo chọn mô hình khác; ghi rõ bản so thì so được; người dự án khác không xem được', async () => {
    await api(t.app, engineer).get(`/mo-hinh/${v1}/so-sanh`).expect(400);
    const r = (await api(t.app, engineer).get(`/mo-hinh/${v1}/so-sanh?voi=${v2}`).expect(200)).body;
    expect(r.tong).toMatchObject({ them: 1, bot: 1 }); // chiều ngược lại: sàn bị bớt, tường được thêm
    expect(r.them[0].loaiIfc).toBe('IFCWALL');
    await api(t.app, engineer).get(`/mo-hinh/${v2}/so-sanh?voi=${v2}`).expect(400);
    await api(t.app, outsider).get(`/mo-hinh/${v2}/so-sanh`).expect(404);
  });
});
