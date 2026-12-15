/**
 * GD-22a: cộng tác giả lập cho các mục demo còn trống — "Chuyển giao việc" (lô chuyển giao việc), "Tin nhắn" (nhóm ban chỉ huy công
 * trường, trao đổi một-một, nhóm lãnh đạo công ty) và "Sổ nội bộ" (bản ghi theo biểu mẫu nội bộ GL-8d) của các dự án có phần tiền.
 *
 * Chỉ gọi API như các phần GL-8 khác. Mỗi mục tự nhận biết đã làm (nhóm cùng tên đã có, người nguồn đã có lô chuyển giao, dự án đã có bản
 * ghi biểu mẫu) nên chạy lại không tạo trùng. Máy chạy thử nạp phần văn phòng dự án (GL-8d) trước khi có biểu mẫu công ty, nên sổ nội bộ
 * của các dự án trống: phần này bổ sung khi biểu mẫu đã có. Mọi nội dung là giả lập, không có số điện thoại hay thông tin người thật.
 */
import { createHash } from 'node:crypto';
import type { ApiClient } from './fake-data-loader.js';
import { OFFICE_FORM_CODES, officeFormCode, type OfficeContext, type OfficeUser } from './fake-company-office.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

export const COLLAB_COMPANY_UNIT = 'cong-tac:cong-ty';

const call = (api: ApiClient, token: string, method: string, path: string, body?: unknown) => api.call(method, path, body ?? null, token);

/** Mã tin nhắn cố định theo khóa (UUID dạng v4): gửi lại cùng tin thì máy chủ nhận ra là tin đã có. */
export function stableMessageId(key: string): string {
  const h = createHash('sha256').update(`gd22a:${key}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Tên nhóm ban chỉ huy công trường của dự án (dấu hiệu đã làm phần tin nhắn). */
export function siteGroupName(code: string, sfx: string): string {
  return `Ban chỉ huy ${code} (giả lập)${sfx}`;
}

export function companyGroupName(sfx: string): string {
  return `Ban giám đốc – trưởng phòng (giả lập)${sfx}`;
}

interface Conversation { id: string; ten?: string; loai?: string }

async function conversations(c: OfficeContext, token: string): Promise<Conversation[]> {
  const body = (await call(c.api, token, 'GET', '/lien-lac/cuoc-tro-chuyen')) as Json;
  return (body?.cuoc ?? []) as Conversation[];
}

async function say(c: OfficeContext, who: OfficeUser, conversationId: string, key: string, text: string): Promise<void> {
  await call(c.api, await who.token(), 'POST', `/lien-lac/cuoc-tro-chuyen/${conversationId}/tin`, { clientMessageId: stableMessageId(key), noiDung: text });
}

// ================================================================ Toàn công ty

/** Nhóm trao đổi lãnh đạo – trưởng phòng do tổng giám đốc giả lập lập, vài tin về giao ban, công nợ, hồ sơ dự thầu. */
export async function loadCompanyCollab(c: OfficeContext): Promise<Record<string, number>> {
  const n: Record<string, number> = {};
  const boss = await c.user('tgd.cty.gialap');
  const bossT = await boss.token();
  const name = companyGroupName(c.sfx);
  if ((await conversations(c, bossT)).some((x) => x.ten === name)) return n;
  const heads: OfficeUser[] = [];
  // Chỉ người có quyền nhắn tin (LIEN_LAC_DUNG): ban giám đốc, kế toán trưởng, phòng vật tư.
  for (const u of ['pgd.thicong.gialap', 'ktt.cty.gialap', 'vattu.tp.gialap']) heads.push(await c.user(u));
  const group = (await call(c.api, bossT, 'POST', '/lien-lac/nhom', { ten: name, thanhVienIds: heads.map((h) => h.id) })) as Json;
  const [deputy, chief, materials] = heads as [OfficeUser, OfficeUser, OfficeUser];
  const lines: [OfficeUser, string][] = [
    [boss, 'Sáng thứ Hai giao ban như thường lệ, các phòng gửi số liệu tuần trước 17 giờ chủ nhật (giả lập).'],
    [chief, 'Phòng kế toán đã tổng hợp công nợ phải thu quá hạn, sẽ trình trong buổi giao ban (giả lập).'],
    [deputy, 'Các công trường báo khối lượng tuần đạt khoảng 90% kế hoạch, chậm chủ yếu do mưa (giả lập).'],
    [materials, 'Giá thép tuần này tăng nhẹ, phòng vật tư đề xuất chốt đơn sớm cho hai dự án (giả lập).'],
    [boss, 'Đồng ý, phòng vật tư lập tờ trình gửi tôi trong ngày (giả lập).'],
  ];
  for (const [k, [who, text]] of lines.entries()) await say(c, who, group.id, `cong-ty${c.sfx}:${k}`, text);
  n.nhomTinNhan = 1;
  n.tinNhan = lines.length;
  return n;
}

// ================================================================ Từng dự án

export interface ProjectCollabSpec {
  code: string;
  index: number;
  projectId: string;
}

/**
 * Một dự án: (1) nhóm ban chỉ huy và trao đổi một-một chỉ huy trưởng – kỹ thuật; (2) lô chuyển giao việc tạm thời khi kỹ thuật hiện
 * trường nghỉ phép (dự án thứ 1, 4, 7… có thêm lô trả lại); (3) bản ghi sổ nội bộ nếu dự án chưa có. Mục nào đã có thì bỏ qua.
 * Trả số đã tạo; rỗng nghĩa là cả ba mục đã có.
 */
export async function loadProjectCollab(c: OfficeContext, s: ProjectCollabSpec): Promise<Record<string, number>> {
  const n: Record<string, number> = {};
  const add = (k: string, v = 1) => (n[k] = (n[k] ?? 0) + v);
  const manager = await c.actor('CHI_HUY_TRUONG', s.code);
  const engineer = await c.actor('KY_THUAT_HIEN_TRUONG', s.code);
  const director = await c.actor('GIAM_DOC_DU_AN', s.code);
  const boss = await c.user('tgd.cty.gialap');
  const keeperSpec = (c.data.nguoiDung as Json[]).find((u) => u.vaiTro === 'THU_KHO' && !u.taiKhoanNgoai && (u.duAn ?? []).includes(s.code));
  const keeper = keeperSpec ? await c.user(keeperSpec.tenDangNhap) : null;
  const mT = await manager.token();
  const eT = await engineer.token();
  const bossT = await boss.token();

  // 1. Tin nhắn.
  const name = siteGroupName(s.code, c.sfx);
  if (!(await conversations(c, mT)).some((x) => x.ten === name)) {
    const members = [engineer.id, boss.id, ...(keeper ? [keeper.id] : [])];
    const group = (await call(c.api, mT, 'POST', '/lien-lac/nhom', { ten: name, thanhVienIds: members, duAnId: s.projectId })) as Json;
    const lines: [OfficeUser, string][] = [
      [manager, `Sáng mai đổ bê tông bản mặt đoạn đầu tuyến ${s.code}, kỹ thuật kiểm tra lại cốp pha và cốt thép trước 6 giờ (giả lập).`],
      [engineer, 'Đã kiểm tra xong, còn hai vị trí con kê chưa đủ, tổ thép đang bổ sung (giả lập).'],
      ...(keeper ? [[keeper, 'Kho còn đủ xi măng cho ca sáng, thép phi 16 dự kiến về chiều mai (giả lập).'] as [OfficeUser, string]] : []),
      [manager, 'Trạm trộn xác nhận cấp 3 xe bồn đầu tiên lúc 6 giờ 30, đề nghị bố trí người đón xe ở cổng (giả lập).'],
      [boss, 'Lưu ý an toàn khi đổ ban đêm, đủ đèn chiếu sáng và rào chắn (giả lập).'],
      [engineer, 'Đã gửi ảnh nghiệm thu cốt thép vào nhật ký, mời tư vấn giám sát ký xác nhận (giả lập).'],
    ];
    for (const [k, [who, text]] of lines.entries()) await say(c, who, group.id, `${s.code}${c.sfx}:nhom:${k}`, text);
    add('nhomTinNhan');
    add('tinNhan', lines.length);
    const direct = (await call(c.api, mT, 'POST', '/lien-lac/mot-mot', { nguoiId: engineer.id })) as Json;
    await say(c, manager, direct.id, `${s.code}${c.sfx}:mot-mot:0`, 'Chiều nay em gửi anh bảng khối lượng tuần để chốt báo cáo nhé (giả lập).');
    await say(c, engineer, direct.id, `${s.code}${c.sfx}:mot-mot:1`, 'Vâng, em gửi trước 16 giờ ạ (giả lập).');
    add('tinNhan', 2);
  }

  // 2. Chuyển giao việc: kỹ thuật hiện trường nghỉ phép một tuần, việc đang làm chuyển tạm cho chỉ huy trưởng.
  const batches = (await call(c.api, bossT, 'GET', `/cong-viec/chuyen-giao?nguoiId=${engineer.id}`)) as Json[];
  if (batches.length === 0) {
    const tasks: Json[] = [];
    const titles = [
      `Đo đạc, lập hồ sơ hoàn công đoạn đầu tuyến ${s.code} (giả lập)`,
      `Theo dõi bảo dưỡng bê tông bản mặt ${s.code} (giả lập)`,
      `Tổng hợp khối lượng phát sinh tuần ${s.code} (giả lập)`,
    ];
    for (const [k, tieuDe] of titles.entries()) {
      tasks.push(await call(c.api, mT, 'POST', '/cong-viec', {
        tieuDe, nguoiThucHienId: engineer.id, duAnId: s.projectId, uuTien: k === 0 ? 'CAO' : 'BINH_THUONG',
        ngayBatDau: c.addDays(c.today, -2), han: c.addDays(c.today, 5 + k), xacNhanQuaTai: true,
      }));
    }
    add('congViec', tasks.length);
    const batch = (await call(c.api, bossT, 'POST', '/cong-viec/chuyen-giao', {
      nguonId: engineer.id, lyDo: 'NGHI_PHEP', ghiChu: `Kỹ thuật hiện trường ${s.code} nghỉ phép một tuần; chỉ huy trưởng nhận tạm (giả lập).`,
      tamThoi: true, ngayTraLai: c.addDays(c.today, 7), nguoiMoiChoTatCa: manager.id, viec: tasks.map((t) => ({ id: t.id })), xacNhanQuaTai: true,
    })) as Json;
    add('loChuyenGiao');
    if (s.index % 3 === 0 && batch?.id) {
      // Người nghỉ về sớm: trả lại việc theo lô (lô mới tham chiếu lô cũ).
      await call(c.api, bossT, 'POST', `/cong-viec/chuyen-giao/${batch.id}/tra-lai`, { xacNhanQuaTai: true });
      add('loChuyenGiao');
    }
  }

  // 3. Sổ nội bộ: bản ghi theo biểu mẫu nội bộ của công ty (GL-8d) khi dự án chưa có.
  const forms = (await call(c.api, eT, 'GET', '/bieu-mau-noi-bo')) as { id: string; ma: string }[];
  const formOf = (code: string) => forms.find((f) => f.ma === officeFormCode(code, c.sfx));
  const truckForm = formOf(OFFICE_FORM_CODES.xe);
  const ppeForm = formOf(OFFICE_FORM_CODES.bhld);
  const entriesOf = async (formId: string) => (((await call(c.api, eT, 'GET', `/du-an/${s.projectId}/bieu-mau-noi-bo/${formId}/ban-ghi`)) as Json).banGhi ?? []).length as number;
  if (truckForm && (await entriesOf(truckForm.id)) === 0) {
    const cargo = ['Đá dăm', 'Cát', 'Bê tông thương phẩm', 'Thép'];
    for (let k = 0; k < cargo.length; k++) {
      await call(c.api, eT, 'POST', `/du-an/${s.projectId}/bieu-mau-noi-bo/${truckForm.id}/ban-ghi`, {
        giaTri: { bien_so: `Xe giả lập ${s.index + 1}-${k + 1}`, ngay: c.addDays(c.today, -k), hang: cargo[k], khoi_luong: String(10 + k * 4), co_phieu: k !== 2 },
      });
    }
    add('banGhiSoNoiBo', cargo.length);
  }
  if (ppeForm && (await entriesOf(ppeForm.id)) === 0) {
    const dT = await director.token();
    const entry = (await call(c.api, mT, 'POST', `/du-an/${s.projectId}/bieu-mau-noi-bo/${ppeForm.id}/ban-ghi`, {
      giaTri: { noi_dung: 'Mũ bảo hộ, áo phản quang, giày bảo hộ cho tổ đội mới vào (giả lập)', so_bo: String(8 + s.index), ngay_can: c.addDays(c.today, 4) },
    })) as Json;
    if (s.index % 2 === 0) {
      await call(c.api, mT, 'POST', `/ban-ghi-bieu-mau/${entry.id}/trinh-duyet`, {});
      await call(c.api, dT, 'POST', `/ban-ghi-bieu-mau/${entry.id}/duyet`, { yKien: 'Đồng ý cấp (giả lập).' });
    }
    add('banGhiSoNoiBo');
  }
  return n;
}
