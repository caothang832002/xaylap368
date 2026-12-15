// Nạp dữ liệu giả lập M1 (data/gia-lap/m1-du-an-cau-duong.json, docs/40 mục 7) QUA API của máy chủ,
// bằng tài khoản đúng vai trò cho từng bước — nên mọi quy tắc nghiệp vụ, phân quyền, người lập không tự duyệt,
// SUB-01, kiểm tra pháp lý đều được áp như khi người dùng thật thao tác.

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

export interface ApiClient {
  call(method: string, path: string, body: unknown, token: string): Promise<Json>;
  login(username: string, password: string): Promise<string>;
  /** Gửi tệp dạng multipart (trường tệp tên `tep`) kèm các trường chữ — dùng cho API nhập tệp (GL-4f nhập tiến độ). */
  upload?(path: string, fields: Record<string, string>, file: { name: string; type: string; content: string | Uint8Array }, token: string): Promise<Json>;
  /** GD-22d: địa chỉ gốc API (ví dụ http://127.0.0.1:3000/api) — phần camera gửi yêu cầu có ký tới cổng nhận cùng máy chủ. */
  baseUrl?: string;
}

export interface LoadOptions {
  /** Ngày dùng để tính các ngày dạng "HOM_NAY+n". */
  today: Date;
  /** Hậu tố thêm vào mã và tên đăng nhập (bài kiểm thử dùng để không trùng giữa các lần chạy). */
  suffix: string;
  /** Mật khẩu đặt cho các tài khoản giả lập. */
  password: string;
}

export interface LoadResult {
  duAnId: string;
  hopDongNhanThauId: string;
  hopDongGiaoThauIds: string[];
  baoLanhIds: string[];
  tamUngId: string;
  taiKhoan: Record<string, string>;
}

/** Ngày dạng YYYY-MM-DD hoặc "HOM_NAY+n" (n ngày sau ngày nạp). */
export function resolveDate(value: string, today: Date): string {
  const match = /^HOM_NAY([+-]\d+)$/.exec(value);
  if (!match) return value;
  const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()) + Number(match[1]) * 86_400_000);
  return d.toISOString().slice(0, 10);
}

export async function loadFakeData(api: ApiClient, adminToken: string, data: Json, opts: LoadOptions): Promise<LoadResult> {
  const sfx = opts.suffix;
  const call = (token: string, method: string, path: string, body?: unknown) => api.call(method, path, body ?? {}, token);

  // 1. Tài khoản giả lập.
  const users: Record<string, { id: string; token: string; role: string; companyWide: boolean }> = {};
  for (const u of data.nguoiDung) {
    const username = `${u.tenDangNhap}${sfx}`;
    const created = await call(adminToken, 'POST', '/nguoi-dung', { tenDangNhap: username, hoTen: u.hoTen, matKhau: opts.password });
    if (u.toanCongTy) await call(adminToken, 'POST', `/nguoi-dung/${created.id}/vai-tro`, { vaiTro: u.vaiTro, duAnId: null });
    users[u.vaiTro] = { id: created.id, token: '', role: u.vaiTro, companyWide: !!u.toanCongTy };
    users[u.vaiTro].token = await api.login(username, opts.password);
  }
  const tok = (role: string) => users[role].token;

  // 2. Đối tác (quản trị danh mục).
  const partners: Record<string, string> = {};
  for (const p of data.doiTac) {
    const created = await call(adminToken, 'POST', '/doi-tac', {
      ma: `${p.ma}${sfx}`,
      ten: p.ten,
      maSoThue: p.maSoThue,
      vaiTro: p.vaiTro,
      laPhapNhan368: p.laPhapNhan368 ?? false,
      boQuaTrungMaSoThue: sfx !== '',
    });
    partners[p.khoa] = created.id;
  }
  for (const line of data.hanMucNganHang) {
    await call(tok('KE_TOAN_TRUONG'), 'PUT', `/ngan-hang/${partners[line.nganHang]}/han-muc`, { hanMuc: line.hanMuc });
  }

  // 3. Dự án, gói thầu, giao việc theo dự án.
  const d = data.duAn;
  const project = await call(adminToken, 'POST', '/du-an', {
    ma: `${d.ma}${sfx}`,
    ten: d.ten,
    diaDiem: d.diaDiem,
    loaiCongTrinh: d.loaiCongTrinh,
    capCongTrinh: d.capCongTrinh,
    nguonVon: d.nguonVon,
    chuDauTuId: partners[d.chuDauTu],
    tuVanGiamSatId: partners[d.tuVanGiamSat],
    ngayQuyetDinhDauTu: d.ngayQuyetDinhDauTu,
  });
  const projectId: string = project.id;
  for (const u of Object.values(users)) {
    if (!u.companyWide) await call(adminToken, 'POST', `/nguoi-dung/${u.id}/vai-tro`, { vaiTro: u.role, duAnId: projectId });
  }
  const pkg = await call(tok('PHONG_HOP_DONG'), 'POST', `/du-an/${projectId}/goi-thau`, data.goiThau);

  // 4. Hạng mục (cây WBS, lý trình).
  const wbs: Record<string, string> = {};
  for (const node of data.hangMuc) {
    const created = await call(tok('PHONG_HOP_DONG'), 'POST', `/du-an/${projectId}/hang-muc`, {
      nutChaId: node.cha ? wbs[node.cha] : null,
      ma: node.ma,
      ten: node.ten,
      loai: node.loai,
      lyTrinhTu: node.lyTrinhTu ?? null,
      lyTrinhDen: node.lyTrinhDen ?? null,
    });
    wbs[node.cha ? `${node.cha}/${node.ma}` : node.ma] = created.id;
  }

  // 5. Hợp đồng nhận thầu (liên danh), BOQ 50 dòng gắn hạng mục.
  const h = data.hopDongNhanThau;
  const main = await call(tok('PHONG_HOP_DONG'), 'POST', `/du-an/${projectId}/hop-dong`, {
    chieu: 'NHAN_THAU',
    so: h.so,
    tieuDe: h.tieuDe,
    goiThauId: pkg.id,
    ngayKy: h.ngayKy,
    ngayHieuLuc: h.ngayHieuLuc,
    benGiaoId: partners[h.benGiao],
    benNhanId: partners[h.benNhan],
    giaTri: h.giaTri,
    thueGtgtPhanVan: h.thueGtgtPhanVan,
    thoiHanNgay: h.thoiHanNgay,
    dieuKhoanThanhToan: h.dieuKhoanThanhToan,
    phan: h.phan,
  });
  const partId = (code: string) => main.parts.find((p: Json) => p.code === code).id;
  const v0: string = main.versions[0].id;
  const mainLines: { lineKey: string; code: string; description: string; part: string }[] = [];
  for (const [i, line] of h.boq.entries()) {
    const created = await call(tok('PHONG_HOP_DONG'), 'POST', `/phien-ban/${v0}/boq`, {
      phanId: partId(line.phan),
      maHieu: line.maHieu,
      noiDung: line.noiDung,
      donVi: line.donVi,
      khoiLuong: line.khoiLuong,
      donGia: line.donGia,
      hangMucId: wbs[line.hangMuc.join('/')],
      thuTu: i,
    });
    mainLines.push({ lineKey: created.lineKey, code: line.maHieu, description: line.noiDung, part: line.phan });
  }

  // 6. Liên danh: thành viên, phạm vi việc theo phần hợp đồng (trên phiên bản gốc).
  for (const m of h.lienDanh) {
    const member = await call(tok('PHONG_HOP_DONG'), 'POST', `/hop-dong/${main.id}/lien-danh/thanh-vien`, {
      doiTacId: partners[m.doiTac],
      vaiTro: m.vaiTro,
      giaTri: m.giaTri,
      dauMoiNhanTien: m.dauMoiNhanTien,
    });
    await call(tok('PHONG_HOP_DONG'), 'PUT', `/phien-ban/${v0}/lien-danh/pham-vi`, {
      thanhVienId: member.id,
      dongBoq: mainLines.filter((l) => l.part === m.phamVi).map((l) => l.lineKey),
    });
  }

  // 7. Đưa bản gốc vào hiệu lực: phòng hợp đồng trình ký, giám đốc dự án duyệt.
  await call(tok('PHONG_HOP_DONG'), 'POST', `/phien-ban/${v0}/trinh-ky`);
  await call(tok('GIAM_DOC_DU_AN'), 'POST', `/phien-ban/${v0}/hieu-luc`, { ngayHieuLuc: h.ngayHieuLuc });
  await call(tok('PHONG_HOP_DONG'), 'PUT', `/hop-dong/${main.id}/giu-lai`, h.tienGiuLai);

  // 8. Hai hợp đồng giao thầu, dòng gắn dòng hợp đồng cha (SUB-01 kiểm khi ghi và khi đưa vào hiệu lực).
  const subIds: string[] = [];
  for (const s of data.hopDongGiaoThau) {
    const sub = await call(tok('PHONG_HOP_DONG'), 'POST', `/du-an/${projectId}/hop-dong`, {
      chieu: 'GIAO_THAU',
      so: s.so,
      tieuDe: s.tieuDe,
      ngayKy: s.ngayKy,
      benGiaoId: partners.xl368,
      benNhanId: partners[s.benNhan],
      giaTri: s.giaTri,
      hopDongChaId: main.id,
      phan: s.phan,
    });
    const parents = mainLines.filter((l) => l.code === s.dong.maHieu && l.description.includes(s.dong.cau));
    for (const [i, parent] of parents.entries()) {
      await call(tok('PHONG_HOP_DONG'), 'POST', `/phien-ban/${sub.versions[0].id}/boq`, {
        phanId: sub.parts[0].id,
        maHieu: s.dong.maHieu,
        noiDung: `${parent.description} (giao thầu)`,
        donVi: undefined,
        khoiLuong: s.dong.khoiLuong,
        donGia: s.dong.donGia,
        dongChaLineKey: parent.lineKey,
        thuTu: i,
      });
    }
    await call(tok('PHONG_HOP_DONG'), 'POST', `/phien-ban/${sub.versions[0].id}/trinh-ky`);
    await call(tok('GIAM_DOC_DU_AN'), 'POST', `/phien-ban/${sub.versions[0].id}/hieu-luc`, { ngayHieuLuc: s.ngayKy });
    subIds.push(sub.id);
  }

  // 9. Bốn bảo lãnh (một bảo lãnh còn 10 ngày hết hạn), thu hồi bảo lãnh dự thầu.
  const guaranteeIds: string[] = [];
  let advanceGuaranteeId: string | null = null;
  for (const g of data.baoLanh) {
    const created = await call(tok('KE_TOAN'), 'POST', '/bao-lanh', {
      duAnId: projectId,
      hopDongId: g.ganHopDong ? main.id : null,
      loai: g.loai,
      nganHangId: partners[g.nganHang],
      soThu: `${g.soThu}${sfx}`,
      benNhanId: partners[g.benNhan],
      giaTri: g.giaTri,
      ngayPhatHanh: resolveDate(g.ngayPhatHanh, opts.today),
      ngayHetHan: resolveDate(g.ngayHetHan, opts.today),
      ghiChu: g.ghiChu ?? null,
    });
    if (g.thuHoi) await call(tok('KE_TOAN'), 'POST', `/bao-lanh/${created.id}/thu-hoi`, g.thuHoi);
    if (g.ganTamUng) advanceGuaranteeId = created.id;
    guaranteeIds.push(created.id);
  }

  // 10. Tạm ứng: kế toán lập, kế toán trưởng duyệt lần cấp (người lập không tự duyệt).
  const t = data.tamUng;
  const advance = await call(tok('KE_TOAN'), 'POST', `/hop-dong/${main.id}/tam-ung`, {
    giaTri: t.giaTri,
    cachThuHoi: t.cachThuHoi,
    tyLeThuHoiPhanVan: t.tyLeThuHoiPhanVan,
    batDauThuHoiPhanVan: t.batDauThuHoiPhanVan,
    ketThucThuHoiPhanVan: t.ketThucThuHoiPhanVan,
    baoLanhId: advanceGuaranteeId,
  });
  for (const c of t.lanCap) {
    const d1 = await call(tok('KE_TOAN'), 'POST', `/tam-ung/${advance.id}/cap`, c);
    await call(tok('KE_TOAN_TRUONG'), 'POST', `/cap-tam-ung/${d1.id}/quyet-dinh`, { dongY: true });
  }

  // 11. Nhân sự chủ chốt.
  for (const p of data.nhanSu) await call(tok('PHONG_HOP_DONG'), 'POST', `/du-an/${projectId}/nhan-su`, p);

  return {
    duAnId: projectId,
    hopDongNhanThauId: main.id,
    hopDongGiaoThauIds: subIds,
    baoLanhIds: guaranteeIds,
    tamUngId: advance.id,
    taiKhoan: Object.fromEntries(data.nguoiDung.map((u: Json) => [u.vaiTro, `${u.tenDangNhap}${sfx}`])),
  };
}

/** Client gọi API qua HTTP (fetch), dùng cho lệnh nạp dữ liệu và bài kiểm thử. */
export function httpApiClient(baseUrl: string): ApiClient {
  async function call(method: string, path: string, body: unknown, token: string | null): Promise<Json> {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${path} → ${res.status}: ${text}`);
    return text ? JSON.parse(text) : null;
  }
  async function upload(path: string, fields: Record<string, string>, file: { name: string; type: string; content: string | Uint8Array }, token: string): Promise<Json> {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    form.append('tep', new Blob([typeof file.content === 'string' ? file.content : new Uint8Array(file.content)], { type: file.type }), file.name);
    const res = await fetch(`${baseUrl}${path}`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
    const text = await res.text();
    if (!res.ok) throw new Error(`POST ${path} → ${res.status}: ${text}`);
    return text ? JSON.parse(text) : null;
  }
  return {
    baseUrl,
    call: (method, path, body, token) => call(method, path, body, token),
    upload,
    login: async (username, password) => (await call('POST', '/dang-nhap', { tenDangNhap: username, matKhau: password }, null)).token,
  };
}
