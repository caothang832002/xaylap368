// M19-11 (docs/52 mục 3.6, 3.7; CLAUDE.md "chỉ dùng dữ liệu trong data/gia-lap/"): bộ dữ liệu giả lập năng lực và đào tạo
// data/gia-lap/m19-nang-luc-dao-tao.json đúng các ràng buộc mà API sẽ kiểm khi nạp (mã, cấp, loại chứng chỉ và loại khóa có trong cấu
// hình mặc định, tham chiếu nội bộ, tiền là chuỗi số nguyên đồng) và chỉ chứa số giả rõ ràng (PL-17: không số căn cước, điện thoại,
// tài khoản). Nạp vào cơ sở dữ liệu qua API là việc M19-11b.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_NHAN_SU_CONFIG } from '../../app/server/src/personnel/hr-config.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
const raw = readFileSync(join(process.cwd(), 'data/gia-lap/m19-nang-luc-dao-tao.json'), 'utf8');
const data: any = JSON.parse(raw);
const COMPETENCY_CODE = /^[A-Z0-9_.-]{1,40}$/;
const TITLE_CODE = /^[A-Z0-9_]{1,40}$/;
const DAY = /^(\d{4}-\d{2}-\d{2}|HOM_NAY[+-]\d+)$/;

function keys(list: any[], what: string): Set<string> {
  const set = new Set<string>();
  for (const x of list) {
    expect(set.has(x.khoa), `${what} trùng khóa ${x.khoa}`).toBe(false);
    set.add(x.khoa);
  }
  return set;
}

describe('M19-11 dữ liệu giả lập năng lực và đào tạo', () => {
  it('khung năng lực: mã hợp lệ, không trùng; số cấp 1–10 và đủ mô tả từng cấp; nhóm đúng danh mục', () => {
    keys(data.nangLuc, 'năng lực');
    expect(new Set(data.nangLuc.map((c: any) => c.ma)).size).toBe(data.nangLuc.length);
    for (const c of data.nangLuc) {
      expect(c.ma).toMatch(COMPETENCY_CODE);
      expect(c.soCap).toBeGreaterThanOrEqual(1);
      expect(c.soCap).toBeLessThanOrEqual(10);
      expect(c.moTaCap).toHaveLength(c.soCap);
      expect(['CHUYEN_MON', 'QUAN_LY', 'AN_TOAN', 'PHAN_MEM', 'KHAC']).toContain(c.nhom);
      expect(c.ten).toContain('giả lập');
    }
  });

  it('yêu cầu chức danh: tham chiếu chức danh, năng lực có trong bộ; cấp trong số cấp; chứng chỉ có trong cấu hình, chỉ hành nghề mới có hạng', () => {
    const titles = keys(data.chucDanh, 'chức danh');
    for (const t of data.chucDanh) expect(t.ma).toMatch(TITLE_CODE);
    const comps = new Map(data.nangLuc.map((c: any) => [c.khoa, c]));
    const certs = new Map(DEFAULT_NHAN_SU_CONFIG.loaiChungChi.map((t) => [t.ma, t]));
    for (const block of data.yeuCauChucDanh) {
      expect(titles.has(block.chucDanh)).toBe(true);
      for (const r of block.yeuCau) {
        if (r.loai === 'NANG_LUC') {
          const c: any = comps.get(r.nangLuc);
          expect(c, r.nangLuc).toBeTruthy();
          expect(r.capToiThieu).toBeGreaterThanOrEqual(1);
          expect(r.capToiThieu).toBeLessThanOrEqual(c.soCap);
        } else if (r.loai === 'CHUNG_CHI') {
          const t = certs.get(r.loaiChungChi);
          expect(t, r.loaiChungChi).toBeTruthy();
          if (r.hangToiThieu) expect(t!.hanhNghe).toBe(true);
        } else if (r.loai === 'KINH_NGHIEM') {
          expect(Number.isInteger(r.soThangToiThieu)).toBe(true);
        } else {
          expect(r.loai).toBe('CONG_TRINH');
          expect(r.soCongTrinhToiThieu).toBeGreaterThanOrEqual(1);
        }
      }
    }
  });

  it('khóa đào tạo: loại khóa và loại chứng chỉ có trong cấu hình; cấp đạt không vượt số cấp; kế hoạch năm: quý 1–4, kinh phí là chuỗi số nguyên đồng', () => {
    const courses = keys(data.khoaDaoTao, 'khóa');
    const comps = new Map(data.nangLuc.map((c: any) => [c.khoa, c]));
    const kinds = new Set(DEFAULT_NHAN_SU_CONFIG.loaiKhoaDaoTao.map((k) => k.ma));
    const certs = new Set(DEFAULT_NHAN_SU_CONFIG.loaiChungChi.map((t) => t.ma));
    for (const k of data.khoaDaoTao) {
      expect(k.ma).toMatch(COMPETENCY_CODE);
      expect(kinds.has(k.loai), k.loai).toBe(true);
      if (k.loaiChungChi) expect(certs.has(k.loaiChungChi)).toBe(true);
      else expect(k.soThangHieuLuc).toBeNull();
      for (const x of k.nangLuc) expect(x.cap).toBeLessThanOrEqual((comps.get(x.nangLuc) as any).soCap);
    }
    const titles = new Set(data.chucDanh.map((t: any) => t.khoa));
    for (const l of data.keHoachNam) {
      expect(courses.has(l.khoa)).toBe(true);
      expect([1, 2, 3, 4]).toContain(l.quyDuKien);
      expect(l.kinhPhiDuKien).toMatch(/^\d+$/);
      expect(['DU_KIEN', 'DA_DUYET', 'HUY']).toContain(l.trangThai);
      if (l.doiTuong.chucDanh) expect(titles.has(l.doiTuong.chucDanh)).toBe(true);
    }
  });

  it('nhân viên, chứng chỉ, buổi: tham chiếu đúng; đạt phải có mặt; điểm 0–100; buổi sắp tới chưa có kết quả; ngày đúng dạng', () => {
    const people = keys(data.nhanVien, 'nhân viên');
    const titles = new Set(data.chucDanh.map((t: any) => t.khoa));
    for (const p of data.nhanVien) {
      expect(titles.has(p.chucDanh)).toBe(true);
      expect(p.hoTen).toContain('Giả Lập');
      expect(p.ma).toMatch(/^GL-NS-\d{3}$/);
    }
    for (const c of data.chungChi) {
      expect(people.has(c.nhanVien)).toBe(true);
      expect(c.so).toMatch(/^GL-CC-\d{4}$/);
      expect(c.ngayCap).toMatch(DAY);
      expect(c.ngayHetHan).toMatch(DAY);
    }
    const courses = new Set(data.khoaDaoTao.map((k: any) => k.khoa));
    for (const s of data.buoi) {
      expect(courses.has(s.khoa)).toBe(true);
      expect(data.keHoachNam[s.keHoach].khoa).toBe(s.khoa);
      expect(s.ngay).toMatch(DAY);
      expect(s.tuGio < s.denGio).toBe(true);
      expect(s.chiPhiThucTe).toMatch(/^\d+$/);
      const future = s.ngay.startsWith('HOM_NAY+');
      for (const l of s.nguoiHoc) {
        expect(people.has(l.nhanVien)).toBe(true);
        if (future) expect(l.ketQua ?? 'CHUA_CO').toBe('CHUA_CO');
        if (l.ketQua === 'DAT') expect(l.coMat).toBe(true);
        if (l.diem !== undefined) expect(l.diem >= 0 && l.diem <= 100).toBe(true);
      }
    }
  });

  it('chỉ có số giả rõ ràng: không chuỗi 9–12 chữ số liền (dạng số căn cước, tài khoản), không số điện thoại', () => {
    expect(raw).not.toMatch(/(?<![\d-])\d{9,12}(?!\d)/);
    expect(raw).not.toMatch(/(?<!\d)0[35789]\d{8}(?!\d)/);
    expect(raw).not.toMatch(/soDinhDanh|soTaiKhoan|dienThoai/);
  });
});
