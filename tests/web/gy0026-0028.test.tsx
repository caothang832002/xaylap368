// Phiếu góp ý 22/12. GY-0026: bấm vào một dầm trên mô hình BIM mà không thấy tên cấu kiện (chỉ có mã số ở thẻ phía trên). GY-0028: "So cùng
// một điểm", kéo xoay một ảnh 360 thì ảnh kia đứng yên; người thử còn chọn nhầm hai bên cùng một ngày.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { elementName, IfcNameTag } from '../../app/web/src/bim/IfcNameTag';
import { BimModelPage } from '../../app/web/src/pages/BimPage';
import { Photo360Page } from '../../app/web/src/pages/Photo360Page';
import { mockServer } from './helpers';

const views: { photoId: string; look?: object }[] = [];
vi.mock('../../app/web/src/photos/Photo360View', () => ({
  Photo360View: (props: { photoId: string; label: string; look?: object }) => {
    views.push(props);
    return <div>Bộ xem {props.label}</div>;
  },
}));
vi.mock('../../app/web/src/bim/IfcViewport', () => ({
  IfcViewport: ({ onPick, selectedId, nameOf }: { onPick: (id: number) => void; selectedId: number | null; nameOf: (id: number) => string }) => (
    <div>
      <button type="button" onClick={() => onPick(42)}>Bấm khối dầm</button>
      <p>Trên khung: {selectedId === null ? 'chưa chọn' : nameOf(selectedId)}</p>
    </div>
  ),
}));

const me = { id: 'u1', hoTen: 'Giám đốc giả lập', vaiTro: [{ vaiTro: 'BAN_GIAM_DOC', duAnId: null, quyen: ['DU_AN_XEM'] }], quyenCapRieng: [] };
beforeEach(() => {
  setToken('tok');
  views.length = 0;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setToken(null);
});

describe('GY-0026: tên cấu kiện trên mô hình', () => {
  it('tên lấy từ tệp IFC; tệp không ghi tên thì có loại và mã; nhãn hiện cả tên đang chọn và tên đang rê tới', () => {
    expect(elementName({ expressId: 42, type: 'IFCBEAM', name: 'Dầm Super-T nhịp 1' }, 42)).toBe('Dầm Super-T nhịp 1');
    expect(elementName({ expressId: 7, type: 'IFCBEAM', name: ' ' }, 7)).toBe('IFCBEAM #7 (tệp không ghi tên)');
    expect(elementName(undefined, 9)).toBe('Phần tử #9');
    const { container, rerender } = render(<IfcNameTag selected={null} hover={null} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<IfcNameTag selected="Dầm Super-T nhịp 1" hover="Trụ T1" />);
    expect(screen.getByRole('status', { name: 'Tên cấu kiện' })).toHaveTextContent('Dầm Super-T nhịp 1Trụ T1');
  });

  it('trang mô hình: bấm một khối thì tên hiện trên khung xem và ở thẻ chọn phần tử', async () => {
    mockServer({
      '/api/toi': me,
      '/api/mo-hinh/m1': { id: 'm1', ten: 'Cầu mẫu', phanTu: [{ expressId: 42, globalId: 'g', type: 'IFCBEAM', name: 'Dầm Super-T nhịp 1' }], ghim: [], ganTienDo: [], canhBao: [] },
      '/api/du-an/p1/ton-tai': [],
    });
    render(<BimModelPage projectId="p1" modelId="m1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Mở bộ xem 3D' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Bấm khối dầm' }));
    expect(await screen.findByText('Trên khung: Dầm Super-T nhịp 1')).toBeInTheDocument();
    expect(screen.getByText('Dầm Super-T nhịp 1')).toBeInTheDocument();
  });
});

describe('GY-0028: so cùng một điểm', () => {
  it('chọn điểm thì có sẵn ngày đầu và ngày mới nhất; hai ảnh dùng chung một hướng nhìn; chọn trùng ngày thì nhắc', async () => {
    const shot = (id: string, ngay: string) => ({ id, ngay, diem: 'Điểm 1', tep: `${id}.jpg`, canhBaoTyLe: null });
    const shots = [shot('moi', '2026-12-08'), shot('cu', '2026-11-20')];
    mockServer({
      '/api/toi': me,
      '/api/du-an/p1/anh-360': { anh: shots, diem: [{ ten: 'Điểm 1', anh: shots }] },
      '/api/du-an/p1/anh-360/ghim': { tong: 0, dangMo: 0, daSua: 0, daDong: 0, quaHan: 0, ghim: [] },
      '/api/du-an/p1/anh-360/nguoi-giao': [], '/api/du-an/p1/hang-muc': [], '/api/du-an/p1/ban-ve': [], '/api/du-an/p1/diem-chup-360': { diem: [] },
    });
    render(<Photo360Page projectId="p1" />);
    fireEvent.click(await screen.findByRole('tab', { name: 'So cùng một điểm' }));
    fireEvent.change(await screen.findByLabelText('Điểm'), { target: { value: 'Điểm 1' } });
    expect(screen.getByLabelText('Ngày bên trái')).toHaveValue('cu');
    expect(screen.getByLabelText('Ngày bên phải')).toHaveValue('moi');
    expect(screen.getAllByRole('option', { name: '20/11/2026' }).length).toBe(2);
    fireEvent.click(screen.getByRole('button', { name: 'Mở bộ xem 360' }));
    await waitFor(() => expect(screen.getByText('Bộ xem Bên phải')).toBeInTheDocument());
    const last = (id: string) => views.filter((v) => v.photoId === id).at(-1)!;
    expect(last('cu').look).toBeDefined();
    expect(last('cu').look).toBe(last('moi').look);
    expect(screen.getByText('Kéo xoay một ảnh, ảnh kia xoay theo cùng hướng.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Ngày bên phải'), { target: { value: 'cu' } });
    expect(screen.getByText(/đang chọn cùng một ngày/)).toBeInTheDocument();
  });
});
