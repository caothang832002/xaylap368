// Trang mở khi quét tem vị trí, máy hoặc lô vật tư.
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, Status, useLoad } from '../components/common';
import { Card, Notice, PageHeader, TextInput } from '../components/ui';
import { formatDate } from '../format';
import { isLocationScan, LocationScanView, tokenFromScan } from './location-scan';
import { GateCheckView, isGateScan } from './GateCodesCard';
import { cachedGet } from '../diary/cache';
import type { Me } from '../components/common';

interface Scan {
  loai: string;
  ma?: string;
  ten?: string;
  tenVatTu?: string | null;
  hanKiemDinh?: string | null;
  hanKiemTra?: string | null;
  hetHan?: boolean;
  hetHanKiemDinh?: boolean;
  canhBao?: string | null;
  trangThai?: string;
  lichSu?: { loai: string; ghiChu?: string | null; nguoiNhan?: string | null; luc: string }[];
}

export function QrLabelPage({ token }: { token: string }) {
  const data = useLoad(() => api.get<Scan>(`/nhan-qr/${encodeURIComponent(token)}`), [token]);
  return (
    <section>
      <PageHeader title="Tem vừa quét" />
      <Status state={data}>{(row) => <ScanBody row={row} />}</Status>
    </section>
  );
}

export function QrLookupBox() {
  const [code, setCode] = useState('');
  const [row, setRow] = useState<Scan | null>(null);
  return (
    <Card title="Quét hoặc dán mã tem">
      <TextInput label="Mã trên tem" value={code} onChange={(e) => setCode(e.target.value)} />
      <ActionButton action={async () => { const found = await api.get<Scan>(`/nhan-qr/${encodeURIComponent(tokenFromScan(code) ?? code.trim())}`); setRow(found); return found; }}>Xem</ActionButton>
      {row && <ScanBody row={row} />}
    </Card>
  );
}

function ScanBody({ row }: { row: Scan }) {
  // CC-QR-1 (docs/76 mục 1): mã dán ở cổng mở trang chấm vào / ra của dự án.
  if (isGateScan(row)) return <GateScanBody row={row} />;
  if (isLocationScan(row)) return <LocationScanView row={row} />;
  const title = row.loai === 'MAY' ? `${row.ma} — ${row.ten}` : `${row.ma} — ${row.tenVatTu ?? 'Lô vật tư'}`;
  const expiry = row.hanKiemDinh ?? row.hanKiemTra;
  return (
    <Card title={title}>
      <p>{row.loai === 'MAY' ? 'Máy thi công' : 'Lô vật tư'}{row.trangThai ? ` · ${row.trangThai}` : ''}</p>
      <p>Hạn kiểm tra: {expiry ? formatDate(expiry) : 'Chưa có'}{(row.hetHan || row.hetHanKiemDinh) ? ' — đã quá hạn' : ''}</p>
      {row.canhBao && <Notice tone="cho">{row.canhBao}</Notice>}
      <ul>{(row.lichSu ?? []).slice(0, 15).map((item, i) => <li key={i}>{item.loai}: {item.ghiChu ?? item.nguoiNhan ?? '—'} · {formatDate(item.luc)}</li>)}</ul>
    </Card>
  );
}

function GateScanBody({ row }: { row: Parameters<typeof GateCheckView>[0]['row'] }) {
  const me = useLoad(() => cachedGet<Me & { id?: string }>('/toi'), []);
  return <GateCheckView row={row} me={me.data} />;
}
