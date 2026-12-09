// GD-3 (docs/60 mục 3, 5, 8): phần còn lại của GD-2 — chi tiết hợp đồng, nhập BOQ, form lập mới, nhật ký, nghiệm thu
// chuyển sang bộ thành phần chung (đầu trang, đường dẫn vị trí, thanh thẻ, thẻ, bảng, ô nhập, nút, thông báo, ô trống).
// Kiểm tra tràn ngang ở 390px và 1280px cần trình duyệt thật: scripts/chup-anh-giao-dien.cjs, chạy trong GitHub Actions.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { ActionButton } from '../../app/web/src/components/common';
import { CheckInput, Collapsible, Field, Notice, Table, TextArea } from '../../app/web/src/components/ui';
import { DiaryQueue, memoryPhotoStore, type KeyValueStore } from '../../app/web/src/diary/queue';
import { AcceptanceDetailPage } from '../../app/web/src/pages/AcceptanceDetailPage';
import { AcceptanceCreatePage } from '../../app/web/src/pages/AcceptanceEditPage';
import { AcceptanceProjectPage } from '../../app/web/src/pages/AcceptanceProjectPage';
import { BoqImport } from '../../app/web/src/pages/BoqImportPage';
import { ContractPage } from '../../app/web/src/pages/ContractPage';
import { ContractCreateForm } from '../../app/web/src/pages/CreateForms';
import { DiaryDetailPage } from '../../app/web/src/pages/DiaryDetailPage';
import { DiaryEditPage } from '../../app/web/src/pages/DiaryEditPage';
import { DiaryProjectPage } from '../../app/web/src/pages/DiaryProjectPage';
import { mockServer } from './helpers';

const SRC = join(process.cwd(), 'app/web/src');
const read = (path: string) => readFileSync(join(SRC, path), 'utf8');

beforeEach(() => {
  setToken('tok');
  localStorage.clear();
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const ADMIN = {
  id: 'u1',
  hoTen: 'Quản trị giả lập',
  vaiTro: [{ vaiTro: 'QUAN_TRI', duAnId: null, quyen: ['DU_AN_XEM', 'DU_AN_SUA', 'HOP_DONG_SUA', 'TAM_UNG_SUA', 'BAO_LANH_SUA', 'NHAT_KY_LAP', 'NHAT_KY_XAC_NHAN', 'NGHIEM_THU_LAP', 'NGHIEM_THU_KY'] }],
  quyenCapRieng: [],
};
const CONTRACT = {
  id: 'c1', projectId: 'p1', number: 'HĐ-GL-01', title: 'Thi công cầu giả lập', direction: 'NHAN_THAU', signedDate: '2026-08-01T00:00:00.000Z', effectiveDate: null, value: '100000000000',
  vatRateBp: 800, durationDays: 540, paymentTerms: null, roundingMode: 'HALF_UP', roundingUnit: '1', regimeStatus: 'DA_XAC_NHAN',
  partyA: { name: 'Ban QLDA giả lập' }, partyB: { name: 'Xây lắp 368 (giả lập)' }, parentContract: null, subcontracts: [],
  parts: [{ id: 'part1', code: 'P1', name: 'Phần cầu', priceType: 'DON_GIA_CO_DINH' }],
  versions: [{ id: 'v0', seq: 0, kind: 'GOC', number: 'HĐ-GL-01', status: 'HIEU_LUC', signedDate: '2026-08-01T00:00:00.000Z', effectiveDate: '2026-08-01T00:00:00.000Z', value: '100000000000', cancelledReason: null }],
};
const BOQ = {
  phienBan: CONTRACT.versions[0],
  dong: [{ id: 'l1', lineKey: 'k1', code: 'AF.11213', description: 'Bê tông bệ trụ', unit: 'm3', quantity: '800.0000', unitPrice: '2150000', amount: '1720000000', section: 'Trụ T1', part: CONTRACT.parts[0] }],
  tong: '1720000000',
};
const PROJECT = { id: 'p1', code: 'DA-GL-01', name: 'Dự án cầu giả lập' };
const WBS = [{ id: 'w1', code: 'T1', name: 'Trụ T1', children: [] }];
const DIARY = {
  id: 'd1', projectId: 'p1', contractId: 'c1', date: '2026-11-20T00:00:00.000Z', shift: 'CA_NGAY', authorId: 'u9', status: 'CHO_XAC_NHAN',
  weatherMorning: 'Nắng', weatherAfternoon: null, weatherNight: null, generalNote: 'Thi công bình thường', syncKey: 'khoa-gd3', round: 1,
  submittedAt: '2026-11-20T10:30:00.000Z', confirmedAt: null, correctsDiaryId: 'd0', correctionReason: 'Ghi nhầm khối lượng',
  workLines: [{ id: 'l1', wbsNodeId: 'w1', boqLineKey: 'k1', location: 'Bệ trụ', chainageFromM: null, chainageToM: null, description: 'Đổ bê tông bệ trụ', quantity: '12.5000', unit: 'm3', aiStatus: 'DE_XUAT' }],
  resources: [], materials: [], incidents: [], confirmations: [],
  nguoiLap: 'Kỹ thuật giả lập', thieuTruongBatBuoc: [], conThieuXacNhan: ['CHI_HUY_TRUONG'], dinhChinhBoi: [], canhBao: [],
};
const SETTING = {
  vaiTroKy: { NOI_BO: ['CHI_HUY_TRUONG'], CONG_VIEC: ['CHI_HUY_TRUONG'], GIAI_DOAN: ['CHI_HUY_TRUONG'], HOAN_THANH: ['CHI_HUY_TRUONG'] },
  noiBoDatTruoc: false, canCu: null, laMacDinh: true, trangThaiDoiChieu: 'CHUA-DOI-CHIEU',
  vaiTroCoThe: [{ ma: 'CHI_HUY_TRUONG', ten: 'chỉ huy trưởng', coTaiKhoan: true }], ghiChuPhapLy: 'Phần mềm chỉ ghi nhận hình thức ký (PL-16, chưa đối chiếu).',
};
const RECORD = {
  id: 'r1', projectId: 'p1', contractId: 'c1', requestId: null, type: 'CONG_VIEC', number: 'BB-GL-01', date: '2026-10-10T00:00:00.000Z', wbsNodeId: 'w1', location: 'Thân trụ',
  basisDrawings: null, basisStandards: null, basisTests: null, basisMaterialCerts: null, diaryIds: [], internalRecordId: null,
  conclusion: 'DAT', defects: null, defectsDueDate: null, status: 'NHAP', authorId: 'u9', nguoiLap: 'Kỹ thuật giả lập', round: 0, submittedAt: null, signedAt: null, cancelReason: null,
  version: 2, previousVersionId: 'r0', revisionReason: 'Sửa khối lượng', reacceptsId: null, signedHash: null,
  lines: [{ id: 'l1', boqLineKey: 'k1', quantity: '30', note: null, maHieu: 'AF.11213', noiDung: 'Bê tông bệ trụ', donVi: 'm3', khoiLuongHopDong: '800.0000', luyKeNghiemThu: '150.0000', vuotNhatKy: true, choPhatSinh: false }],
  signatures: [], tinhVaoLuyKe: false, canhBao: [], vaiTroKyBatBuoc: ['CHI_HUY_TRUONG'], conThieuChuKy: [], phienBanMoi: [], biThayTheBoiId: null, nghiemThuLai: [], banDaKyNguyenVen: null,
  ghiChuPhapLy: SETTING.ghiChuPhapLy,
};

function memoryStore(): KeyValueStore {
  const map = new Map<string, string>();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
}

describe('GD-3: thành phần bổ sung của bộ thành phần chung', () => {
  it('Bảng tự dựng dòng dùng khung và kiểu bảng chuẩn; ô nhập nhiều dòng, ô nhập tự do, ô đánh dấu có nhãn bấm được', () => {
    const onCheck = vi.fn();
    render(
      <>
        <Table aria-label="Bảng thử">
          <thead>
            <tr>
              <th>Nội dung</th>
              <th className="num">Thành tiền</th>
            </tr>
          </thead>
          <tbody>
            <tr className="ui-dong-loi">
              <td colSpan={2}>Dòng gộp</td>
            </tr>
          </tbody>
        </Table>
        <TextArea label="Lý do" error="Cần ghi lý do." defaultValue="" />
        <Field label="Tệp kèm" hint="Tối đa 20 MB">
          <input type="file" />
        </Field>
        <CheckInput onChange={onCheck}>Tôi đã kiểm tra</CheckInput>
      </>,
    );
    const table = screen.getByRole('table', { name: 'Bảng thử' });
    expect(table).toHaveClass('ui-bang');
    expect(table.parentElement).toHaveClass('ui-bang-khung');
    expect(screen.getByLabelText('Lý do').tagName).toBe('TEXTAREA');
    expect(screen.getByLabelText('Lý do')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('Cần ghi lý do.');
    expect(screen.getByLabelText(/Tệp kèm/)).toHaveAttribute('type', 'file');
    expect(screen.getByText('Tối đa 20 MB')).toHaveClass('ui-o-goi-y');
    fireEvent.click(screen.getByLabelText('Tôi đã kiểm tra'));
    expect(onCheck).toHaveBeenCalledTimes(1);
  });

  it('khối gập mở đóng sẵn; ghi chú có sẵn (passive) không phải vùng báo trạng thái; nút thao tác dùng Nút chuẩn và báo lỗi ngay cạnh', async () => {
    const { container } = render(
      <>
        <Collapsible title="Lập hợp đồng mới">
          <p>Nội dung form</p>
        </Collapsible>
        <Notice passive tone="cho">
          Đây là bản đính chính.
        </Notice>
        <ActionButton variant="phu" small action={() => Promise.reject(new Error('Máy chủ từ chối.'))}>
          Gửi
        </ActionButton>
      </>,
    );
    const box = container.querySelector('details')!;
    expect(box).toHaveClass('ui-the', 'ui-gap-mo');
    expect(box.open).toBe(false);
    expect(screen.getByRole('note')).toHaveClass('ui-thong-bao', 'ui-thong-bao-cho');
    expect(screen.queryByRole('status')).toBeNull();
    const button = screen.getByRole('button', { name: 'Gửi' });
    expect(button).toHaveClass('ui-nut', 'ui-nut-phu', 'ui-nut-nho');
    fireEvent.click(button);
    expect(await screen.findByRole('alert')).toHaveTextContent('Máy chủ từ chối.');
  });
});

describe('GD-3: không còn kiểu rời rạc của màn hình cũ', () => {
  const OLD = ['card', 'cards', 'card-bad', 'table-wrap', 'toolbar', 'form-grid', 'form-rows', 'crumbs', 'tabs', 'badge', 'button', 'secondary', 'link', 'facts', 'muted', 'small', 'error', 'warnings', 'field', 'check', 'no-print', 'print-only', 'row-bad'];
  const files = [...readdirSync(join(SRC, 'pages')).map((f) => `pages/${f}`), 'diary/voice.tsx', 'components/common.tsx', 'App.tsx'];

  it('mọi màn hình chỉ dùng lớp của bộ thành phần (ui-…), không còn lớp kiểu cũ, không viết thẻ bảng hay nút trần', () => {
    for (const file of files) {
      const source = read(file);
      const classes = [...source.matchAll(/className="([^"]*)"/g)].flatMap((m) => m[1].split(/\s+/));
      expect(classes.filter((c) => OLD.includes(c)), file).toEqual([]);
      expect(source, file).not.toMatch(/<table[\s>]/);
      expect(source, file).not.toMatch(/<button[\s>]/);
    }
  });

  it('tệp kiểu cũ (styles.css) chỉ còn kiểu nền cho thẻ HTML, không còn lớp riêng của màn hình nào', () => {
    const css = read('styles.css').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css.match(/(^|[\s,{])\.[a-z][\w-]*/gm) ?? []).toEqual([]);
  });
});

describe('GD-3: chi tiết hợp đồng, nhập BOQ, form lập mới', () => {
  it('chi tiết hợp đồng: đường dẫn vị trí, tên và trạng thái, ô số liệu, thanh thẻ đánh dấu thẻ đang mở, bảng BOQ chuẩn có cột tiền căn phải', async () => {
    mockServer({ '/api/toi': ADMIN, '/api/hop-dong/c1': CONTRACT, '/api/hop-dong/c1/boq': BOQ });
    render(<ContractPage id="c1" tab="boq" />);
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Hợp đồng HĐ-GL-01 Nhận thầu');
    const crumbs = screen.getByRole('navigation', { name: 'Vị trí' });
    expect(within(crumbs).getByRole('link', { name: 'Dự án' })).toHaveAttribute('href', '#/du-an');
    expect(within(crumbs).getByText('HĐ-GL-01')).toHaveAttribute('aria-current', 'page');
    expect(screen.getByText('100.000.000.000 đ')).toHaveClass('ui-so-lieu-gia-tri');
    const tabs = screen.getByRole('navigation', { name: 'Các phần của hợp đồng' });
    expect(tabs).toHaveClass('ui-the-chon');
    expect(within(tabs).getByRole('link', { name: 'Phần hợp đồng và BOQ' })).toHaveAttribute('aria-current', 'page');
    expect(within(tabs).getByRole('link', { name: 'Tạm ứng' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'Nhập BOQ từ Excel' })).toHaveClass('ui-nut', 'ui-nut-chinh');
    expect(screen.getByRole('button', { name: 'Xuất Excel' })).toHaveClass('ui-nut-phu');
    const table = await screen.findByRole('table');
    expect(table).toHaveClass('ui-bang');
    expect(within(table).getByRole('columnheader', { name: 'Thành tiền' })).toHaveClass('num');
    expect(within(table).getByText('1.720.000.000')).toHaveClass('num');
    expect(within(table).getByText('Bê tông bệ trụ').closest('td')).toHaveClass('ui-cot-rong');
  });

  it('hợp đồng chưa có tạm ứng: ô trống có hướng dẫn thay cho dòng chữ xám', async () => {
    mockServer({ '/api/toi': ADMIN, '/api/hop-dong/c1': CONTRACT, '/api/hop-dong/c1/tam-ung': [], '/api/bao-lanh': [], '/api/doi-tac': [] });
    render(<ContractPage id="c1" tab="tam-ung" />);
    expect((await screen.findByText('Chưa có tạm ứng.')).closest('.ui-o-trong')).not.toBeNull();
    expect(screen.getByText(/Lập tạm ứng ở khối phía trên/)).toBeInTheDocument();
  });

  it('form lập hợp đồng: nằm trong khối gập mở, nhãn trên ô, tiền hiện dạng 1.234.567.890 đồng ngay dưới ô, nút của bộ thành phần', async () => {
    mockServer({ '/api/toi': ADMIN, '/api/doi-tac': [] });
    const { container } = render(<ContractCreateForm projectId="p1" bidPackages={[]} contracts={[]} />);
    expect(await screen.findByText('Lập hợp đồng mới')).toBeInTheDocument();
    expect(container.querySelector('details.ui-gap-mo form')).toHaveClass('ui-luoi-o');
    const money = screen.getByLabelText('Giá trị hợp đồng (đồng)');
    expect(money.closest('.ui-o')).not.toBeNull();
    fireEvent.change(money, { target: { value: '1234567890' } });
    expect(screen.getByText('1.234.567.890 đồng')).toHaveClass('ui-o-goi-y');
    expect(screen.getByLabelText('Điều khoản thanh toán').tagName).toBe('TEXTAREA');
    expect(screen.getByRole('button', { name: 'Thêm phần' })).toHaveClass('ui-nut', 'ui-nut-phu');
    expect(screen.getByRole('button', { name: 'Lập hợp đồng' })).toHaveClass('ui-nut', 'ui-nut-chinh');
  });

  it('nhập BOQ: đầu trang có đường dẫn vị trí; hợp đồng không có phiên bản nháp thì hiện ghi chú vàng; nút đọc thử là nút chính', () => {
    mockServer({});
    render(<BoqImport contract={{ id: 'c1', number: 'HĐ-GL-01', parts: [{ id: 'part1', code: 'P1', name: 'Phần cầu' }], versions: [{ id: 'v0', seq: 0, kind: 'GOC', number: 'HĐ-GL-01', status: 'HIEU_LUC' }] }} />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Nhập BOQ từ Excel');
    expect(within(screen.getByRole('navigation', { name: 'Vị trí' })).getByRole('link', { name: 'Hợp đồng HĐ-GL-01' })).toHaveAttribute('href', '#/hop-dong/c1/boq');
    expect(screen.getByRole('note')).toHaveTextContent('Hợp đồng không có phiên bản nháp');
    expect(screen.getByRole('note')).toHaveClass('ui-thong-bao-cho');
    expect(screen.getByRole('heading', { level: 2, name: 'Chọn tệp' }).closest('.ui-the')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Đọc thử' })).toHaveClass('ui-nut', 'ui-nut-chinh');
    expect(screen.getByLabelText('Tệp Excel (.xlsx)').closest('.ui-o')).not.toBeNull();
  });
});

describe('GD-3: nhật ký thi công', () => {
  it('nhật ký của dự án: nút lập nhật ký ở đầu trang, thanh thẻ chuẩn, chưa có nhật ký thì hiện ô trống có hướng dẫn', async () => {
    mockServer({ '/api/toi': ADMIN, '/api/du-an/p1': PROJECT, '/api/du-an/p1/nhat-ky': [] });
    render(<DiaryProjectPage projectId="p1" tab="cua-toi" queue={new DiaryQueue(memoryStore(), memoryPhotoStore())} />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Nhật ký thi công — Dự án cầu giả lập' })).toBeInTheDocument();
    const create = screen.getByRole('link', { name: 'Lập nhật ký hôm nay' });
    expect(create).toHaveClass('ui-nut', 'ui-nut-chinh');
    expect(create.closest('.ui-dau-trang-nut')).not.toBeNull();
    const tabs = screen.getByRole('navigation', { name: 'Các phần của nhật ký' });
    expect(within(tabs).getByRole('link', { name: 'Của tôi' })).toHaveAttribute('aria-current', 'page');
    expect(within(tabs).getByRole('link', { name: 'Lịch' })).toHaveAttribute('href', '#/du-an/p1/nhat-ky/lich');
    expect(screen.getByRole('heading', { level: 2, name: 'Trạng thái đồng bộ' }).closest('.ui-the')).not.toBeNull();
    expect((await screen.findByText('Bạn chưa có nhật ký nào trên máy chủ ở dự án này.')).closest('.ui-o-trong')).not.toBeNull();
  });

  it('lập nhật ký: mỗi nhóm là một thẻ có tiêu đề, nhãn trên ô, hàng nút lưu nằm trong thanh cố định cuối màn hình (điện thoại)', async () => {
    mockServer({ '/api/toi': ADMIN, '/api/du-an/p1': PROJECT, '/api/du-an/p1/hop-dong': [], '/api/du-an/p1/hang-muc': WBS, '/api/doi-tac': [], '/api/du-an/p1/nhat-ky/mau': { truongBatBuoc: [], trangThaiDoiChieu: 'CHUA-DOI-CHIEU', cacTruong: [] } });
    render(<DiaryEditPage projectId="p1" syncKey="khoa-gd3-01" queue={new DiaryQueue(memoryStore(), memoryPhotoStore())} />);
    const general = await screen.findByRole('region', { name: 'Thông tin chung' });
    expect(general).toHaveClass('ui-the');
    expect(within(general).getByRole('heading', { level: 2, name: 'Thông tin chung' })).toBeInTheDocument();
    expect(screen.getByLabelText('Ghi chú chung').closest('.ui-o')).not.toBeNull();
    const save = screen.getByRole('button', { name: 'Lưu nháp' });
    expect(save).toHaveClass('ui-nut', 'ui-nut-phu');
    expect(save.closest('.ui-nut-cuoi')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Lưu và gửi xác nhận' })).toHaveClass('ui-nut-chinh');
    expect(screen.getByRole('link', { name: 'Về danh sách' })).toHaveAttribute('href', '#/du-an/p1/nhat-ky');
  });

  it('chi tiết nhật ký: trạng thái ở đầu trang, ô số liệu, ghi chú đính chính, nhãn "AI đề xuất" theo màu chờ (PL-18), bảng công việc chuẩn', async () => {
    mockServer({ '/api/toi': ADMIN, '/api/nhat-ky/d1': DIARY, '/api/du-an/p1': PROJECT, '/api/du-an/p1/hang-muc': WBS, '/api/hop-dong/c1': { id: 'c1', number: 'HĐ-GL-01' }, '/api/tep': [] });
    render(<DiaryDetailPage id="d1" queue={new DiaryQueue(memoryStore(), memoryPhotoStore())} />);
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Nhật ký thi công ngày 20/11/2026 Chờ xác nhận');
    expect(screen.getByText('Công việc', { selector: '.ui-so-lieu-nhan' }).closest('.ui-so-lieu')).toHaveTextContent('1');
    expect(screen.getByRole('note')).toHaveTextContent('bản đính chính');
    // PL-18: dòng do AI đề xuất chưa được người lập duyệt vẫn mang nhãn riêng.
    expect(screen.getByText('AI đề xuất · chưa duyệt')).toHaveClass('ui-nhan', 'ui-nhan-cho');
    expect(screen.getByRole('table', { name: 'Công việc trong ngày' })).toHaveClass('ui-bang');
    expect(screen.getByRole('button', { name: 'In nhật ký' })).toHaveClass('ui-nut', 'ui-nut-phu');
    expect(screen.getByRole('navigation', { name: 'Vị trí' }).closest('.ui-khong-in')).not.toBeNull();
    expect(screen.getByText(/chưa đối chiếu với mẫu nhà nước \(CHUA-DOI-CHIEU\)/)).toHaveClass('ui-chi-in');
  });
});

describe('GD-3: nghiệm thu', () => {
  it('nghiệm thu của dự án: nút lập biên bản ở đầu trang, hàng lọc có khung, bảng chuẩn; chưa có biên bản thì hiện ô trống', async () => {
    const rows = [{ id: 'r1', number: 'BB-GL-01', version: 1, type: 'CONG_VIEC', date: '2026-10-10T00:00:00.000Z', location: 'Thân trụ', status: 'CHO_KY', conclusion: 'DAT', contractId: 'c1', reacceptsId: null, soDong: 1 }];
    let list: unknown[] = rows;
    mockServer({ '/api/toi': ADMIN, '/api/du-an/p1': PROJECT, '/api/du-an/p1/hop-dong': [{ id: 'c1', number: 'HĐ-GL-01' }], '/api/du-an/p1/nghiem-thu/bien-ban': () => ({ body: list }) });
    const first = render(<AcceptanceProjectPage projectId="p1" tab="bien-ban" />);
    expect(await screen.findByRole('table')).toHaveClass('ui-bang');
    const create = screen.getByRole('link', { name: 'Lập biên bản nghiệm thu' });
    expect(create).toHaveClass('ui-nut', 'ui-nut-chinh');
    expect(create.closest('.ui-dau-trang-nut')).not.toBeNull();
    expect(screen.getByLabelText('Trạng thái').closest('.ui-thanh-khung')).not.toBeNull();
    expect(within(screen.getByRole('navigation', { name: 'Các phần của nghiệm thu' })).getByRole('link', { name: 'Biên bản' })).toHaveAttribute('aria-current', 'page');
    first.unmount();
    list = [];
    render(<AcceptanceProjectPage projectId="p1" tab="bien-ban" />);
    expect((await screen.findByText('Chưa có biên bản nghiệm thu.')).closest('.ui-o-trong')).not.toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('lập biên bản: bốn nhóm là bốn thẻ có tiêu đề; chưa có dòng thì ô trống chỉ cách thêm; nút lưu trong thanh cố định', async () => {
    mockServer({ '/api/toi': ADMIN, '/api/du-an/p1/hop-dong': [{ id: 'c1', number: 'HĐ-GL-01' }], '/api/du-an/p1/hang-muc': WBS, '/api/hop-dong/c1/boq': { dong: [] }, '/api/du-an/p1/nghiem-thu/bien-ban': [] });
    render(<AcceptanceCreatePage projectId="p1" requestId={null} />);
    const form = await screen.findByRole('form', { name: 'Biên bản nghiệm thu' });
    expect(within(form).getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Thông tin chung', 'Căn cứ nghiệm thu', 'Khối lượng nghiệm thu đợt này', 'Kết luận']);
    for (const h of within(form).getAllByRole('heading', { level: 2 })) expect(h.closest('.ui-the')).not.toBeNull();
    expect(within(form).getByText('Chưa có dòng khối lượng.').closest('.ui-o-trong')).not.toBeNull();
    expect(within(form).getByRole('button', { name: 'Lưu nháp' }).closest('.ui-nut-cuoi')).not.toBeNull();
    expect(within(form).getByRole('link', { name: 'Thôi' })).toHaveClass('ui-nut', 'ui-nut-phu');
  });

  it('chi tiết biên bản: ghi chú phiên bản là ghi chú tĩnh, nhãn "Vượt nhật ký" theo màu chờ và không vào bản in, đầu trang không vào bản in', async () => {
    mockServer({ '/api/toi': ADMIN, '/api/nghiem-thu/bien-ban/r1': RECORD, '/api/du-an/p1': PROJECT, '/api/du-an/p1/hop-dong': [{ id: 'c1', number: 'HĐ-GL-01' }], '/api/hop-dong/c1': { id: 'c1', number: 'HĐ-GL-01' }, '/api/du-an/p1/hang-muc': WBS, '/api/du-an/p1/nghiem-thu/cau-hinh': SETTING, '/api/tep': [] });
    render(<AcceptanceDetailPage id="r1" />);
    const title = await screen.findByRole('heading', { level: 1 });
    expect(title).toHaveTextContent('Biên bản nghiệm thu BB-GL-01 · phiên bản 2 Nháp');
    expect(title.closest('.ui-khong-in')).not.toBeNull();
    const versionNote = screen.getAllByRole('note').find((note) => note.textContent?.includes('phiên bản'));
    expect(versionNote?.textContent).toMatch(/phiên bản\s*2/);
    expect(versionNote?.textContent).toMatch(/Sửa khối lượng/);
    expect(screen.queryByRole('status')).toBeNull();
    const badge = screen.getByText('Vượt nhật ký');
    expect(badge).toHaveClass('ui-nhan', 'ui-nhan-cho');
    expect(badge.closest('.ui-khong-in')).not.toBeNull();
    const table = screen.getByRole('table', { name: 'Khối lượng nghiệm thu' });
    expect(table).toHaveClass('ui-bang');
    expect(within(table).getByText('Bê tông bệ trụ').closest('tr')).toHaveClass('ui-dong-loi');
    expect(screen.getByRole('button', { name: 'In biên bản' })).toHaveClass('ui-nut', 'ui-nut-phu');
  });
});
