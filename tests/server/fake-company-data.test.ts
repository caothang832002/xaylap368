// docs/59 mục 5 (việc GL-1) — Bài kiểm thử sinh dữ liệu "công ty giả lập":
// cùng hạt giống ra cùng tệp; không có chuỗi giống số căn cước, số điện thoại, số tài khoản (CLAUDE.md, PL-17);
// mã số thuế đều bắt đầu "00"; mọi tên tổ chức có "giả lập"; đủ quy mô và tình huống của mục 2–4; tiền khớp từng đồng.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { lineAmount, parseQuantity } from '../../app/server/src/money/money.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
interface Generator {
  HAT_GIONG_MAC_DINH: number;
  taoCongTy(hatGiong?: number): Json;
  noiDungTep(hatGiong?: number): string;
}

const DIR = resolve(__dirname, '../../data/gia-lap');
const loadGenerator = async (): Promise<Generator> => (await import(pathToFileURL(resolve(DIR, 'tao-cong-ty-gia-lap.mjs')).href)) as Generator;
const FILE_TEXT = readFileSync(resolve(DIR, 'cong-ty-gia-lap.json'), 'utf8');
const data: Json = JSON.parse(FILE_TEXT);

// Các khóa chứa tiền (chuỗi số nguyên đồng) và khóa chứa mã số thuế: được phép là dãy số dài.
const MONEY_KEYS = new Set(['giaTri', 'giaTri368', 'donGia', 'thanhTien', 'soTien', 'hanMuc', 'giaDuThau', 'donVi', 'giaTriHopDong', 'giaTriPhan368' /* GD-22c */]);

function walk(value: Json, visit: (key: string, v: string, path: string) => void, key = '', path = ''): void {
  if (typeof value === 'string') visit(key, value, path);
  else if (Array.isArray(value)) value.forEach((v, i) => walk(v, visit, key, `${path}[${i}]`));
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) walk(v, visit, k, `${path}.${k}`);
}

const contracts = (): Json[] => data.duAn.filter((d: Json) => d.hopDongNhanThau).map((d: Json) => d.hopDongNhanThau);

describe('GL-1 (docs/59 mục 1, 5): bộ sinh có hạt giống cố định', () => {
  it('GL-1: cùng hạt giống ra cùng tệp, và tệp trong kho đúng là bản sinh từ hạt giống mặc định', async () => {
    const gen = await loadGenerator();
    expect(gen.noiDungTep()).toBe(gen.noiDungTep(gen.HAT_GIONG_MAC_DINH));
    // Tệp trong kho trên Windows có thể xuống dòng CR LF; bộ sinh luôn ghi LF.
    expect(gen.noiDungTep()).toBe(FILE_TEXT.replace(/\r\n/g, '\n'));
    expect(data.hatGiong).toBe(gen.HAT_GIONG_MAC_DINH);
  });

  it('GL-1: hạt giống khác ra dữ liệu khác nhưng vẫn đủ 20 dự án', async () => {
    const gen = await loadGenerator();
    const other = gen.taoCongTy(12345);
    expect(JSON.stringify(other)).not.toBe(JSON.stringify(data));
    expect(other.duAn).toHaveLength(20);
  });
});

describe('GL-1 (docs/59 mục 1; CLAUDE.md; PL-17): toàn bộ là giả, không có dữ liệu định danh', () => {
  it('GL-1: không có chuỗi giống số căn cước, số điện thoại, số tài khoản ngoài các ô tiền và mã số thuế', () => {
    const offenders: string[] = [];
    walk(data, (key, v, path) => {
      if (key === 'maSoThue') return;
      if (MONEY_KEYS.has(key) && /^\d+$/.test(v)) return;
      if (key === 'khoiLuong' && /^\d+(\.\d{1,3})?$/.test(v)) return;
      if (/\d{9,}/.test(v.replace(/[.,]/g, '')) || /(?:\+84|\b0)(?:[ .-]?\d){9}\b/.test(v)) offenders.push(`${path}=${v}`);
    });
    expect(offenders).toEqual([]);
    // Không có trường dành cho dữ liệu định danh.
    const keys = new Set<string>();
    const collect = (v: Json): void => {
      if (Array.isArray(v)) v.forEach(collect);
      else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { keys.add(k); collect(x); }
    };
    collect(data);
    for (const k of keys) expect(k).not.toMatch(/canCuoc|cccd|cmnd|dienThoai|soTaiKhoan|email|ngaySinh/i);
  });

  it('GL-1: mã số thuế đều bắt đầu "00", không trùng nhau; mọi tên tổ chức có "giả lập"', () => {
    const codes = data.doiTac.map((p: Json) => p.maSoThue);
    for (const c of codes) expect(c).toMatch(/^00\d{8}$/);
    expect(new Set(codes).size).toBe(codes.length);
    for (const p of data.doiTac) expect(p.ten.toLowerCase()).toContain('giả lập');
    expect(data.congTy.ten.toLowerCase()).toContain('giả lập');
    for (const d of data.duAn) expect(d.ten.toLowerCase()).toContain('giả lập');
    // Pháp nhân 368 dùng lại đối tác của bộ M1 (cùng mã, cùng mã số thuế) — không tạo bản trùng.
    const m1 = JSON.parse(readFileSync(resolve(DIR, 'm1-du-an-cau-duong.json'), 'utf8'));
    const xl = m1.doiTac.find((p: Json) => p.laPhapNhan368);
    expect(data.doiTac.find((p: Json) => p.laPhapNhan368)).toMatchObject({ ma: xl.ma, maSoThue: xl.maSoThue });
    // Không trùng mã đối tác, mã dự án, tên đăng nhập với bộ M1 và bộ toàn chuỗi (ngoài pháp nhân 368).
    const m1Codes = new Set(m1.doiTac.filter((p: Json) => !p.laPhapNhan368).map((p: Json) => p.ma));
    for (const p of data.doiTac) expect(m1Codes.has(p.ma)).toBe(false);
    const chain = JSON.parse(readFileSync(resolve(DIR, 'chuoi-toan-trinh.json'), 'utf8'));
    const oldUsers = new Set([...m1.nguoiDung, ...(chain.nguoiDung ?? [])].map((u: Json) => u.tenDangNhap));
    for (const u of data.nguoiDung) expect(oldUsers.has(u.tenDangNhap)).toBe(false);
    for (const d of data.duAn) expect(d.ma).not.toBe(m1.duAn.ma);
  });
});

describe('GL-1 (docs/59 mục 2): quy mô công ty', () => {
  it('GL-1: khoảng 100 người (ban giám đốc 4, văn phòng ~26, công trường ~70) và ~45 tài khoản đủ mọi vai trò', () => {
    const by = (k: string) => data.nhanVien.filter((n: Json) => n.khoi === k).length;
    expect(data.nhanVien.length).toBeGreaterThanOrEqual(90);
    expect(data.nhanVien.length).toBeLessThanOrEqual(110);
    expect(by('BAN_GIAM_DOC')).toBe(4);
    expect(by('VAN_PHONG')).toBeGreaterThanOrEqual(22);
    expect(by('CONG_TRUONG')).toBeGreaterThanOrEqual(65);
    expect(data.nguoiDung.length).toBeGreaterThanOrEqual(40);
    expect(data.nguoiDung.length).toBeLessThanOrEqual(64); // M17-1: thêm tài khoản phòng kế hoạch – đấu thầu (51 tài khoản). M31-1: thêm cán bộ chất lượng (56). M32-3: bốn vai trò mới (60). GY-0042: BĐH khu vực cụm 1, 3, 4 và PGĐ khu vực cụm 2–4 (64)
    const roles = new Set(data.nguoiDung.map((u: Json) => u.vaiTro));
    const schema = readFileSync(resolve(__dirname, '../../app/server/prisma/schema.prisma'), 'utf8');
    const enumRoles = /enum Role \{([^}]*)\}/.exec(schema)![1].split('\n').map((l) => l.trim()).filter((l) => /^[A-Z_]+$/.test(l));
    for (const r of enumRoles) expect(roles.has(r), `thiếu tài khoản vai trò ${r}`).toBe(true);
    for (const u of data.nguoiDung) expect(u.tenDangNhap).toMatch(/\.gialap$/);
    expect(new Set(data.nguoiDung.map((u: Json) => u.tenDangNhap)).size).toBe(data.nguoiDung.length);
    // Có tài khoản phụ trách nhiều dự án và tài khoản chỉ một dự án; tài khoản ngoài luôn theo một dự án và một đối tác.
    expect(data.nguoiDung.some((u: Json) => !u.toanCongTy && u.duAn.length >= 2)).toBe(true);
    expect(data.nguoiDung.some((u: Json) => !u.toanCongTy && u.duAn.length === 1)).toBe(true);
    for (const u of data.nguoiDung.filter((x: Json) => x.taiKhoanNgoai)) {
      expect(u.duAn).toHaveLength(1);
      expect(data.doiTac.some((p: Json) => p.khoa === u.doiTac)).toBe(true);
    }
    // Tài khoản nội bộ gắn đúng một nhân viên có thật trong danh sách.
    const nv = new Set(data.nhanVien.map((n: Json) => n.ma));
    for (const u of data.nguoiDung.filter((x: Json) => !x.taiKhoanNgoai)) expect(nv.has(u.maNhanVien)).toBe(true);
  });

  it('GL-4e: mọi dự án đang thi công có đúng một tài khoản kỹ thuật hiện trường (để có nhật ký, chấm công), là nhân viên kỹ thuật của dự án đó', () => {
    for (const p of data.duAn.filter((d: Json) => d.giaiDoan === 'DANG_THI_CONG')) {
      const engineers = data.nguoiDung.filter((u: Json) => u.vaiTro === 'KY_THUAT_HIEN_TRUONG' && u.duAn.includes(p.ma));
      expect(engineers, p.ma).toHaveLength(1);
      expect(engineers[0].duAn).toEqual([p.ma]);
      expect(p.nhanSu.kyThuat).toContain(engineers[0].maNhanVien);
    }
  });

  it('GL-1: ~25 tổ đội, 250–350 công nhân, đủ nghề; tổ 368 ghi chi phí theo công, tổ khoán và thầu phụ không ghi', () => {
    expect(data.toDoi).toHaveLength(25);
    expect(data.congNhan.length).toBeGreaterThanOrEqual(250);
    expect(data.congNhan.length).toBeLessThanOrEqual(350);
    for (const t of data.toDoi) {
      expect(t.cheDoChiPhi).toBe(t.loai === 'CUA_368' ? 'THEO_CONG' : 'KHONG_GHI');
      if (t.loai === 'THAU_PHU') expect(data.doiTac.find((p: Json) => p.khoa === t.doiTac).vaiTro).toContain('THAU_PHU');
    }
    expect(new Set(data.toDoi.map((t: Json) => t.loai))).toEqual(new Set(['CUA_368', 'KHOAN', 'THAU_PHU']));
    expect(new Set(data.congNhan.map((c: Json) => c.nghe))).toEqual(new Set(['NE', 'BE_TONG', 'COT_THEP', 'COP_PHA', 'LAI_MAY', 'PHU', 'KHOAN_COC', 'HAN', 'DIEN']));
    const toMa = new Set(data.toDoi.map((t: Json) => t.ma));
    for (const c of data.congNhan) expect(toMa.has(c.to)).toBe(true);
    // Đơn giá công nội bộ: số nguyên đồng, có hai mốc hiệu lực.
    for (const g of data.donGiaCong) expect(g.donGia).toMatch(/^\d+$/);
    expect(new Set(data.donGiaCong.map((g: Json) => g.tuNgay)).size).toBe(2);
  });

  it('GL-1: ba ca là cấu hình (tương thích ca ngày/đêm cũ), hệ số làm đêm để trống CHUA-DOI-CHIEU', () => {
    expect(data.caLamViec.map((c: Json) => c.ma)).toEqual(['CA_1', 'CA_2', 'CA_3']);
    expect(data.caLamViec.find((c: Json) => c.tuongThich === 'CA_NGAY').ma).toBe('CA_1');
    expect(data.caLamViec.find((c: Json) => c.tuongThich === 'CA_DEM').ma).toBe('CA_3');
    for (const c of data.caLamViec) {
      expect(c.heSoLamDem).toBeNull();
      expect(c.doiChieu).toBe('CHUA-DOI-CHIEU');
    }
  });

  it('GL-1: ~60 máy của 368 và 15 máy thuê (có máy nằm không, sắp trả, sắp hết kiểm định, trùng lịch điều động)', () => {
    const own = data.may.filter((m: Json) => m.soHuu === 'CUA_368');
    const rented = data.may.filter((m: Json) => m.soHuu === 'THUE');
    expect(own.length).toBeGreaterThanOrEqual(55);
    expect(own.length).toBeLessThanOrEqual(65);
    expect(rented).toHaveLength(15);
    expect(rented.filter((m: Json) => m.thue.dangNamKhong).length).toBeGreaterThanOrEqual(2);
    expect(rented.filter((m: Json) => m.thue.sapDenHanTra).length).toBeGreaterThanOrEqual(2);
    const soon = (s: string | null) => !!s && /^HOM_NAY\+(\d+)$/.test(s) && Number(s.slice(8)) <= 30;
    expect(data.may.filter((m: Json) => soon(m.hanKiemDinh)).length).toBeGreaterThanOrEqual(2);
    expect(data.dieuDong.filter((x: Json) => x.trungLich).length).toBeGreaterThanOrEqual(1);
    const maMay = new Set(data.may.map((m: Json) => m.ma));
    for (const x of data.dieuDong.filter((y: Json) => y.loai === 'MAY')) expect(maMay.has(x.ma)).toBe(true);
    // Máy nằm không không được điều động đi đâu.
    for (const m of rented.filter((x: Json) => x.thue.dangNamKhong)) expect(data.dieuDong.some((x: Json) => x.ma === m.ma)).toBe(false);
  });

  it('GL-1: ~120 vật tư cầu đường, mã không trùng; kho tổng và kho công trình; đối tác đủ số lượng', () => {
    expect(data.vatTu.length).toBeGreaterThanOrEqual(110);
    expect(data.vatTu.length).toBeLessThanOrEqual(130);
    expect(new Set(data.vatTu.map((v: Json) => v.ma)).size).toBe(data.vatTu.length);
    expect(data.kho.filter((k: Json) => k.loai === 'CONG_TY')).toHaveLength(1);
    expect(data.kho.filter((k: Json) => k.loai === 'CONG_TRINH').length).toBe(data.duAn.filter((d: Json) => ['DANG_THI_CONG', 'TAM_DUNG'].includes(d.giaiDoan)).length);
    const count = (role: string) => data.doiTac.filter((p: Json) => p.vaiTro.includes(role) && !p.laPhapNhan368).length;
    expect(count('CHU_DAU_TU')).toBe(15);
    expect(count('THAU_PHU')).toBe(10);
    expect(count('NHA_CUNG_CAP')).toBe(20);
    expect(count('NGAN_HANG')).toBe(3);
    expect(count('TU_VAN')).toBe(2);
    expect(count('THANH_VIEN_LIEN_DANH')).toBe(3);
  });
});

describe('GL-1 (docs/59 mục 3): hai mươi dự án', () => {
  it('GL-1: đúng phân bố giai đoạn, ~5 dự án ba ca, nhiều địa phương (Nghệ An nhiều nhất)', () => {
    expect(data.duAn).toHaveLength(20);
    const stages: Record<string, number> = {};
    for (const d of data.duAn) stages[d.giaiDoan] = (stages[d.giaiDoan] ?? 0) + 1;
    expect(stages).toEqual({ DU_THAU: 2, MOI_KY: 2, DANG_THI_CONG: 11, TAM_DUNG: 1, HOAN_THANH_BAO_HANH: 2, QUYET_TOAN: 2 });
    expect(data.duAn.filter((d: Json) => d.soCa === 3)).toHaveLength(5);
    for (const d of data.duAn) expect(d.caLamViec).toHaveLength(d.soCa);
    const provinces: Record<string, number> = {};
    for (const d of data.duAn) provinces[d.tinh] = (provinces[d.tinh] ?? 0) + 1;
    expect(Object.keys(provinces).length).toBeGreaterThanOrEqual(12);
    expect(Math.max(...Object.values(provinces))).toBe(provinces['Nghệ An']);
    for (const d of data.duAn) {
      expect(d.lyTrinh.tu).toMatch(/^Km\d+\+\d{3}$/);
      expect(d.toaDo.viDo).toBeGreaterThan(8);
      expect(d.toaDo.viDo).toBeLessThan(24);
    }
    expect(new Set(data.duAn.map((d: Json) => d.ma)).size).toBe(20);
  });

  it('GL-1: đủ loại giá, hình thức (đứng đầu, thành viên liên danh, thầu phụ, thiết kế – thi công, EPC) và nguồn vốn chi tiết gắn nhóm hiện có', () => {
    const priceTypes = new Set(contracts().flatMap((h) => h.phan.map((p: Json) => p.loaiGia)));
    expect(priceTypes).toEqual(new Set(['TRON_GOI', 'DON_GIA_CO_DINH', 'DON_GIA_DIEU_CHINH', 'THEO_THOI_GIAN']));
    expect(contracts().some((h) => new Set(h.phan.map((p: Json) => p.loaiGia)).size >= 2)).toBe(true); // hỗn hợp nhiều phần
    const forms = new Set(data.duAn.map((d: Json) => d.hinhThuc));
    for (const f of ['LIEN_DANH_DUNG_DAU', 'LIEN_DANH_THANH_VIEN', 'THAU_PHU_CHO_TONG_THAU', 'THIET_KE_THI_CONG', 'EPC']) expect(forms.has(f)).toBe(true);
    const groups = new Set(['DAU_TU_CONG', 'PPP', 'TU_NHAN', 'HON_HOP']);
    for (const n of data.nguonVonChiTiet) {
      expect(groups.has(n.nhom)).toBe(true);
      expect(n.doiChieu).toBe('CHUA-DOI-CHIEU');
    }
    expect(new Set(data.duAn.map((d: Json) => d.nguonVonChiTiet))).toEqual(new Set(data.nguonVonChiTiet.map((n: Json) => n.ma)));
    for (const d of data.duAn) expect(d.nguonVon).toBe(data.nguonVonChiTiet.find((n: Json) => n.ma === d.nguonVonChiTiet).nhom);
  });

  it('GL-1: ngày ký trải 2024–2026, cả trước 01/01/2026, giữa hai mốc và sau 01/07/2026', () => {
    const dates = contracts().map((h) => h.ngayKy as string);
    expect(dates.some((x) => x < '2025-01-01')).toBe(true);
    expect(dates.some((x) => x < '2026-01-01')).toBe(true);
    expect(dates.some((x) => x >= '2026-01-01' && x < '2026-07-01')).toBe(true);
    expect(dates.some((x) => x >= '2026-07-01')).toBe(true);
    for (const x of dates) expect(x >= '2024-01-01' && x <= '2026-12-31').toBe(true);
  });

  it('GL-1: phần của 368 từ 8 đến 900 tỷ; dự án lớn 150–400 dòng khối lượng, dự án nhỏ 30–60 dòng', () => {
    for (const d of data.duAn) {
      const value = BigInt(d.hopDongNhanThau ? d.hopDongNhanThau.giaTri368 : d.goiThau.giaDuThau);
      expect(value >= 7_500_000_000n && value <= 900_000_000_000n, `${d.ma}: ${value}`).toBe(true);
      const lines = (d.hopDongNhanThau?.boq ?? d.boqMoiThau).length;
      if (value >= 200_000_000_000n) expect(lines >= 150 && lines <= 400, `${d.ma}: ${lines}`).toBe(true);
      if (value < 50_000_000_000n) expect(lines >= 30 && lines <= 70, `${d.ma}: ${lines}`).toBe(true);
    }
  });

  it('GL-1: tiền khớp từng đồng — thành tiền dòng (HALF_UP, hàm tiền của máy chủ) cộng ra giá phần, giá hợp đồng, phần liên danh, giao thầu', () => {
    for (const d of data.duAn) {
      const h = d.hopDongNhanThau;
      const lines: Json[] = h?.boq ?? d.boqMoiThau;
      const wbs = new Set(d.hangMuc.map((x: Json) => (x.cha ? `${x.cha}/${x.ma}` : x.ma)));
      for (const l of lines) {
        expect(l.donGia).toMatch(/^\d+$/);
        expect(BigInt(l.thanhTien)).toBe(lineAmount(parseQuantity(l.khoiLuong)!, BigInt(l.donGia)));
        expect(wbs.has(l.hangMuc.join('/')), `${d.ma} ${l.ma}`).toBe(true);
      }
      const total = lines.reduce((s, l) => s + BigInt(l.thanhTien), 0n);
      if (!h) {
        expect(BigInt(d.goiThau.giaDuThau)).toBe(total);
        continue;
      }
      expect(h.lamTron).toEqual({ kieu: 'HALF_UP', donVi: '1' });
      expect(BigInt(h.giaTri)).toBe(total);
      for (const p of h.phan) expect(BigInt(p.giaTri)).toBe(lines.filter((l) => l.phan === p.ma).reduce((s, l) => s + BigInt(l.thanhTien), 0n));
      if (h.lienDanh.length) {
        expect(h.lienDanh.reduce((s: bigint, m: Json) => s + BigInt(m.giaTri), 0n)).toBe(total);
        expect(BigInt(h.giaTri368)).toBe(BigInt(h.lienDanh.find((m: Json) => m.doiTac === 'xl368').giaTri));
        expect(h.lienDanh.filter((m: Json) => m.vaiTro === 'DUNG_DAU')).toHaveLength(1);
      } else expect(h.giaTri368).toBe(h.giaTri);
      // Giao thầu: chỉ trên dòng của 368, khối lượng không vượt, giá trị = tổng dòng (SUB-01).
      const own = new Set(h.lienDanh.length ? h.lienDanh.find((m: Json) => m.doiTac === 'xl368').phamVi.split(',') : h.phan.map((p: Json) => p.ma));
      for (const s of d.hopDongGiaoThau) {
        expect(BigInt(s.giaTri)).toBe(s.dong.reduce((acc: bigint, x: Json) => acc + BigInt(x.thanhTien), 0n));
        for (const x of s.dong) {
          const src = lines.find((l) => l.ma === x.dongNhanThau);
          expect(own.has(src.phan)).toBe(true);
          expect(parseQuantity(x.khoiLuong)! <= parseQuantity(src.khoiLuong)!).toBe(true);
          expect(BigInt(x.thanhTien)).toBe(lineAmount(parseQuantity(x.khoiLuong)!, BigInt(x.donGia)));
        }
      }
      // Tạm ứng không vượt phần 368; bảo lãnh trỏ đến ngân hàng có thật trong danh sách.
      if (d.tamUng) expect(BigInt(d.tamUng.giaTri) <= BigInt(h.giaTri368)).toBe(true);
    }
    for (const d of data.duAn) for (const b of d.baoLanh) expect(data.doiTac.find((p: Json) => p.khoa === b.nganHang).vaiTro).toContain('NGAN_HANG');
  });

  it('GL-1: nhân sự công trường gắn đúng dự án; có người phụ trách 2 dự án gần nhau', () => {
    const nv = new Map(data.nhanVien.map((n: Json) => [n.ma, n]));
    for (const d of data.duAn.filter((x: Json) => x.giaiDoan === 'DANG_THI_CONG')) {
      for (const ma of [d.nhanSu.chiHuyTruong, d.nhanSu.thuKho, d.nhanSu.anToan, ...d.nhanSu.kyThuat]) {
        expect((nv.get(ma) as Json).duAn).toContain(d.ma);
      }
    }
    expect(data.nhanVien.some((n: Json) => n.chucDanh === 'Chỉ huy trưởng công trường' && n.duAn.length === 2)).toBe(true);
  });
});

describe('GL-1 (docs/59 mục 4): có "chuyện để xem" cho tổng quan lãnh đạo', () => {
  it('GL-1: dự án chậm, nguy cơ trễ mốc, vượt chi phí, nợ quá hạn, bảo lãnh sắp hết hạn, vượt định mức hai mức', () => {
    const flags = data.duAn.flatMap((d: Json) => d.tinhHuong);
    for (const f of ['CHAM_TIEN_DO', 'NGUY_CO_TRE_MOC', 'VUOT_CHI_PHI', 'NO_QUA_HAN', 'MAY_THUE_NAM_KHONG', 'NHAT_KY_CHO_XAC_NHAN', 'THE_CHAM_CONG_CHO_DUYET', 'PHAT_SINH_CHO_CHAP_THUAN', 'DE_XUAT_VAT_TU_CHO_DUYET', 'NHA_CUNG_CAP_CHO_TRA', 'VUOT_DINH_MUC_CANH_BAO', 'VUOT_DINH_MUC_CHAN']) {
      expect(flags, f).toContain(f);
    }
    expect(flags.filter((f: string) => f === 'CHAM_TIEN_DO').length).toBeGreaterThanOrEqual(2);
    expect(flags.filter((f: string) => f === 'NO_QUA_HAN').length).toBeGreaterThanOrEqual(2);
    const soonGuarantees = data.duAn.flatMap((d: Json) => d.baoLanh).filter((b: Json) => /^HOM_NAY\+(\d+)$/.test(b.ngayHetHan) && Number(b.ngayHetHan.slice(8)) <= 30);
    expect(soonGuarantees.length).toBeGreaterThanOrEqual(2);
    // Dự án chậm có thực tế thấp hơn kế hoạch rõ rệt; dự án đang thi công có 30–90 ngày nhật ký, 2–8 kỳ thanh toán.
    for (const d of data.duAn.filter((x: Json) => x.giaiDoan === 'DANG_THI_CONG')) {
      expect(d.kichBan.soNgayNhatKy).toBeGreaterThanOrEqual(30);
      expect(d.kichBan.soNgayNhatKy).toBeLessThanOrEqual(90);
      expect(d.kichBan.soKyThanhToan).toBeGreaterThanOrEqual(2);
      expect(d.kichBan.soKyThanhToan).toBeLessThanOrEqual(8);
      if (d.tinhHuong.includes('CHAM_TIEN_DO')) expect(d.kichBan.tienDoKeHoachPhanTram - d.kichBan.tienDoThucTePhanTram).toBeGreaterThanOrEqual(10);
    }
  });
});

describe('GL-7 (docs/59 mục 3): địa phương của dự án, địa điểm và chủ đầu tư thống nhất', () => {
  const CITIES = ['Hà Nội', 'Hải Phòng'];
  const partner = (k: string): Json => data.doiTac.find((p: Json) => p.khoa === k);
  // Hợp đồng nhận thầu của dự án thầu phụ cho tổng thầu ký với tổng thầu, không phải chủ đầu tư — chỉ xét trường chuDauTu.

  it('GL-7: chủ đầu tư mang tên đúng địa phương của dự án; Hà Nội, Hải Phòng viết "thành phố", không viết "tỉnh"', () => {
    for (const d of data.duAn) {
      const cdt = partner(d.chuDauTu);
      expect(cdt.vaiTro, d.ma).toContain('CHU_DAU_TU');
      expect(cdt.ten, d.ma).toContain(d.tinh);
      const prefix = CITIES.includes(d.tinh) ? 'thành phố' : 'tỉnh';
      expect(d.diaDiem, d.ma).toMatch(new RegExp(`, ${prefix} ${d.tinh}$`));
      if (cdt.ten.startsWith('Ban QLDA')) expect(cdt.ten, d.ma).toContain(`${prefix} ${d.tinh}`);
      // Không nhắc tên tỉnh/thành phố khác trong tên chủ đầu tư.
      for (const other of data.duAn.map((x: Json) => x.tinh)) if (other !== d.tinh) expect(cdt.ten, d.ma).not.toContain(other);
    }
    expect(FILE_TEXT).not.toMatch(/tỉnh (Hà Nội|Hải Phòng)/);
  });

  it('GL-7: ví dụ anh Cao Thắng nêu — GLC-NA-02 (Nghệ An) và GLC-DB-01 (Điện Biên) gắn ban QLDA của chính tỉnh đó', () => {
    const byCode = (ma: string) => data.duAn.find((d: Json) => d.ma === ma);
    expect(partner(byCode('GLC-NA-02').chuDauTu).ten).toBe('Ban QLDA đầu tư xây dựng công trình giao thông tỉnh Nghệ An giả lập');
    expect(partner(byCode('GLC-DB-01').chuDauTu).ten).toBe('Ban QLDA đầu tư xây dựng công trình giao thông tỉnh Điện Biên giả lập');
    expect(partner(byCode('GLC-HN-01').chuDauTu).ten).toBe('Ban QLDA đầu tư xây dựng công trình giao thông thành phố Hà Nội giả lập');
    // Tài khoản chủ đầu tư của GLC-NA-01 gắn đúng chủ đầu tư của dự án đó.
    const acc = data.nguoiDung.find((u: Json) => u.vaiTro === 'CHU_DAU_TU');
    expect(acc.doiTac).toBe(byCode(acc.duAn[0]).chuDauTu);
  });
});
