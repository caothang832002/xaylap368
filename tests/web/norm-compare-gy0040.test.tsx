// GY-0040 (phiếu góp ý mở lại 24/12, bài 7i): người lập đơn mua không có quyền xem kho ở dự án (đội trưởng được cấp quyền lập đơn mua)
// thì phần chọn dòng BOQ không gọi ngầm `hop-dong/:id/dinh-muc/doi-chieu` (máy chủ cần KHO_XEM, trả 403). Có quyền thì gọi như cũ.
import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useBoqChoices } from '../../app/web/src/pages/StockBoq';
import { mockServer } from './helpers';

const me = (quyen: string[]) => ({ id: 'u1', hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro: 'X', duAnId: 'p1', quyen: ['DU_AN_XEM', ...quyen] }], quyenCapRieng: [] });
const CONTRACTS = [{ id: 'c1', number: 'HĐ-GL-01', direction: 'NHAN_THAU' }];

function Probe() {
  const choices = useBoqChoices('p1', '2026-12-24');
  return <p>{choices.ready ? `Hợp đồng ${choices.contractId}` : 'Đang tải'}</p>;
}

const routes = (who: unknown) => ({ '/api/toi': who, '/api/du-an/p1/hop-dong': CONTRACTS, '/api/hop-dong/c1/boq': { dong: [] }, '/api/hop-dong/c1/dinh-muc/doi-chieu': { dong: [], vatTu: [] } });
const compareCalls = (server: ReturnType<typeof mockServer>) => server.calls.filter((c) => c.url.includes('/dinh-muc/doi-chieu'));

describe('GY-0040: bảng đối chiếu định mức chỉ gọi khi có quyền xem kho', () => {
  it('không có KHO_XEM ở dự án thì không gọi đối chiếu định mức', async () => {
    const server = mockServer(routes(me(['DON_MUA_LAP', 'DON_MUA_XEM'])));
    render(<Probe />);
    await screen.findByText('Hợp đồng c1');
    await waitFor(() => expect(server.calls.some((c) => c.url.startsWith('/api/hop-dong/c1/boq'))).toBe(true));
    await new Promise((r) => setTimeout(r, 30));
    expect(compareCalls(server)).toHaveLength(0);
  });

  it('có KHO_XEM thì gọi như cũ', async () => {
    const server = mockServer(routes(me(['KHO_XEM'])));
    render(<Probe />);
    await waitFor(() => expect(compareCalls(server).length).toBeGreaterThan(0));
  });
});
