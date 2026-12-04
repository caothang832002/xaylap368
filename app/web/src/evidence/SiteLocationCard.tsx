// M22-6b (docs/55 mục 3.3, 6.4): tọa độ tâm công trường và bán kính chấp nhận trong màn hình dự án.
// Tọa độ trống = không kiểm vị trí ảnh. Lưu qua PATCH /du-an/:id (cần DU_AN_SUA, máy chủ kiểm).
import { useEffect, useState } from 'react';
import { api } from '../api';
import { errorText } from '../components/common';
import { Button, Card, TextInput } from '../components/ui';
import { currentPosition } from './photo';

export interface SiteLocation {
  siteLatitude?: string | null;
  siteLongitude?: string | null;
  siteRadiusM?: number | null;
}

const LAT = /^-?\d{1,2}(\.\d{1,6})?$/;
const LON = /^-?\d{1,3}(\.\d{1,6})?$/;

/** Kiểm ô nhập trước khi gửi; trả lỗi tiếng Việt hoặc dữ liệu gửi máy chủ. */
export function siteLocationPayload(lat: string, lon: string, radius: string): { error: string } | { body: { viDoCongTruong: string | null; kinhDoCongTruong: string | null; banKinhCongTruongM?: number } } {
  const a = lat.trim();
  const b = lon.trim();
  if ((a === '') !== (b === '')) return { error: 'Cần nhập cả vĩ độ và kinh độ, hoặc để trống cả hai.' };
  if (a && (!LAT.test(a) || Math.abs(Number(a)) > 90)) return { error: 'Vĩ độ công trường không hợp lệ (ví dụ 21.028511).' };
  if (b && (!LON.test(b) || Math.abs(Number(b)) > 180)) return { error: 'Kinh độ công trường không hợp lệ (ví dụ 105.804817).' };
  const r = radius.trim();
  if (r && (!/^\d+$/.test(r) || Number(r) < 50 || Number(r) > 500_000)) return { error: 'Bán kính là số mét nguyên, từ 50 đến 500.000.' };
  return { body: { viDoCongTruong: a || null, kinhDoCongTruong: b || null, ...(r ? { banKinhCongTruongM: Number(r) } : {}) } };
}

export function SiteLocationCard({ projectId, site, canEdit, onSaved }: { projectId: string; site: SiteLocation; canEdit: boolean; onSaved?: () => void }) {
  const [lat, setLat] = useState(site.siteLatitude ?? '');
  const [lon, setLon] = useState(site.siteLongitude ?? '');
  const [radius, setRadius] = useState(String(site.siteRadiusM ?? 2000));
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setLat(site.siteLatitude ?? '');
    setLon(site.siteLongitude ?? '');
    setRadius(String(site.siteRadiusM ?? 2000));
  }, [site.siteLatitude, site.siteLongitude, site.siteRadiusM]);

  const hasSite = Boolean(site.siteLatitude && site.siteLongitude);
  return (
    <Card title="Vị trí công trường (kiểm vị trí ảnh hiện trường)">
      {!canEdit ? (
        <p>
          {hasSite
            ? `Tâm công trường ${site.siteLatitude}, ${site.siteLongitude} · bán kính ${(site.siteRadiusM ?? 2000).toLocaleString('vi-VN')} m.`
            : 'Chưa nhập tọa độ công trường — ảnh hiện trường không được kiểm vị trí.'}
        </p>
      ) : (
        <>
          <p className="ui-chu-phu ui-chu-nho">Ảnh chụp ngoài bán kính sẽ có cảnh báo "chụp ngoài công trường" (chỉ cảnh báo, không chặn). Để trống tọa độ thì không kiểm vị trí.</p>
          <div className="ui-thanh">
            <TextInput label="Vĩ độ tâm công trường" inputMode="decimal" value={lat} onChange={(e) => setLat(e.target.value)} placeholder="21.028511" />
            <TextInput label="Kinh độ tâm công trường" inputMode="decimal" value={lon} onChange={(e) => setLon(e.target.value)} placeholder="105.804817" />
            <TextInput label="Bán kính chấp nhận (m)" inputMode="numeric" value={radius} onChange={(e) => setRadius(e.target.value)} />
          </div>
          <div className="ui-thanh">
            <Button
              variant="phu" small disabled={busy}
              onClick={async () => {
                setMessage(null);
                const here = await currentPosition();
                if (!here) {
                  setMessage({ ok: false, text: 'Không lấy được vị trí hiện tại (máy chưa cho phép hoặc không có tín hiệu).' });
                  return;
                }
                setLat(here.viDo);
                setLon(here.kinhDo);
              }}
            >
              Lấy vị trí đang đứng
            </Button>
            <Button
              small disabled={busy}
              onClick={async () => {
                const parsed = siteLocationPayload(lat, lon, radius);
                if ('error' in parsed) {
                  setMessage({ ok: false, text: parsed.error });
                  return;
                }
                setBusy(true);
                setMessage(null);
                try {
                  await api.patch(`/du-an/${projectId}`, parsed.body);
                  setMessage({ ok: true, text: 'Đã lưu vị trí công trường.' });
                  onSaved?.();
                } catch (e) {
                  setMessage({ ok: false, text: errorText(e) });
                } finally {
                  setBusy(false);
                }
              }}
            >
              Lưu vị trí công trường
            </Button>
          </div>
        </>
      )}
      {message && <p className={message.ok ? 'ui-chu-phu' : 'ui-chu-loi'} role={message.ok ? 'status' : 'alert'}>{message.text}</p>}
    </Card>
  );
}
