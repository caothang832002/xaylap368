// M20-3 (docs/53 mục 6.6): cấu hình giaoViec. Ai có quyền giao việc đều xem được. Chỉ người xem việc toàn công ty được lưu.
import { useState } from 'react';
import { api } from '../api';
import { canDo, errorText, Status, useLoad } from '../components/common';
import { Breadcrumb, Button, CheckInput, DateInput, FormActions, FormSection, Notice, PageHeader, TextInput } from '../components/ui';
import { href } from '../router';
import { WEEKDAY_LABELS, type GiaoViecConfig, type MeView } from '../work/model';

export function WorkConfigPage() {
  const me = useLoad(() => api.get<MeView>('/toi'), []);
  const state = useLoad(() => api.get<GiaoViecConfig>('/cau-hinh/giao-viec'), []);
  const canSave = me.data ? canDo(me.data, 'GIAO_VIEC_XEM_TOAN_CONG_TY', null) : false;
  return (
    <section>
      <Breadcrumb items={[{ label: 'Việc của tôi', href: href('cong-viec') }, { label: 'Cấu hình giao việc' }]} />
      <PageHeader title="Cấu hình giao việc" />
      {!canSave && me.data && <Notice passive>Bạn xem được cấu hình. Chỉ người xem việc toàn công ty mới sửa.</Notice>}
      <Status state={state}>{(config) => <Form initial={config} canSave={canSave} reload={state.reload} />}</Status>
    </section>
  );
}

function Form({ initial, canSave, reload }: { initial: GiaoViecConfig; canSave: boolean; reload: () => void }) {
  const [config, setConfig] = useState(initial);
  const [holiday, setHoliday] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const setNum = (key: 'gioChoNhan' | 'ngayChoDuyetGiaHan' | 'ngayChoDuyetKetQua' | 'mocNhacNgay', value: string) => {
    setConfig({ ...config, [key]: Number(value) });
  };
  const toggleDay = (day: number, on: boolean) => {
    const days = on ? [...config.ngayLamViec, day] : config.ngayLamViec.filter((item) => item !== day);
    setConfig({ ...config, ngayLamViec: [...new Set(days)].sort((a, b) => a - b) });
  };
  const addHoliday = () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(holiday) || config.ngayNghi.includes(holiday)) return;
    setConfig({ ...config, ngayNghi: [...config.ngayNghi, holiday].sort() });
    setHoliday('');
  };
  const save = async () => {
    setError(null);
    const numbers: [string, number, number, number][] = [
      ['Giờ chờ nhận', config.gioChoNhan, 0, 240],
      ['Ngày chờ duyệt gia hạn', config.ngayChoDuyetGiaHan, 0, 60],
      ['Ngày chờ duyệt kết quả', config.ngayChoDuyetKetQua, 0, 60],
      ['Mốc nhắc trước hạn', config.mocNhacNgay, 0, 60],
    ];
    for (const [label, value, min, max] of numbers) {
      if (!Number.isInteger(value) || value < min || value > max) {
        setError(`${label} phải là số nguyên từ ${min} đến ${max}.`);
        return;
      }
    }
    if (config.ngayLamViec.length === 0) {
      setError('Phải chọn ít nhất một ngày làm việc.');
      return;
    }
    setBusy(true);
    try {
      await api.put('/cau-hinh/giao-viec', config);
      reload();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
      {error && <Notice tone="loi">{error}</Notice>}
      <FormSection title="Nhận việc và nhắc">
        <CheckInput checked={config.tuNhanKhiQuanLyGiao} disabled={!canSave} onChange={(e) => setConfig({ ...config, tuNhanKhiQuanLyGiao: e.target.checked })}>Quản lý giao thì tự nhận</CheckInput>
        <TextInput label="Giờ chờ nhận" type="number" min={0} max={240} value={config.gioChoNhan} disabled={!canSave} onChange={(e) => setNum('gioChoNhan', e.target.value)} />
        <TextInput label="Ngày chờ duyệt gia hạn" type="number" min={0} max={60} value={config.ngayChoDuyetGiaHan} disabled={!canSave} onChange={(e) => setNum('ngayChoDuyetGiaHan', e.target.value)} />
        <TextInput label="Ngày chờ duyệt kết quả" type="number" min={0} max={60} value={config.ngayChoDuyetKetQua} disabled={!canSave} onChange={(e) => setNum('ngayChoDuyetKetQua', e.target.value)} />
        <CheckInput checked={config.tuHoanThanh} disabled={!canSave} onChange={(e) => setConfig({ ...config, tuHoanThanh: e.target.checked })}>Tự hoàn thành khi quá hạn duyệt kết quả</CheckInput>
        <TextInput label="Mốc nhắc trước hạn (ngày làm việc)" type="number" min={0} max={60} value={config.mocNhacNgay} disabled={!canSave} onChange={(e) => setNum('mocNhacNgay', e.target.value)} />
      </FormSection>
      <FormSection title="Ngày làm việc">
        <div className="ui-dong-lap">
          {[1, 2, 3, 4, 5, 6, 7].map((day) => (
            <CheckInput key={day} checked={config.ngayLamViec.includes(day)} disabled={!canSave} onChange={(e) => toggleDay(day, e.target.checked)}>{WEEKDAY_LABELS[day]}</CheckInput>
          ))}
        </div>
      </FormSection>
      <FormSection title="Ngày nghỉ bù">
        <div className="ui-dong-lap">
          <div className="ui-thanh">
            <DateInput label="Thêm ngày nghỉ" value={holiday} disabled={!canSave} onChange={(e) => setHoliday(e.target.value)} />
            {canSave && <Button type="button" variant="phu" onClick={addHoliday}>Thêm</Button>}
          </div>
          <ul className="ui-ds-the">
            {config.ngayNghi.map((day) => (
              <li key={day} className="ui-the ui-the-gon">
                <div className="ui-thanh">
                  <span>{day.split('-').reverse().join('/')}</span>
                  {canSave && <Button type="button" variant="chu" onClick={() => setConfig({ ...config, ngayNghi: config.ngayNghi.filter((item) => item !== day) })}>Bỏ</Button>}
                </div>
              </li>
            ))}
          </ul>
          {config.ngayNghi.length === 0 && <p className="ui-chu-phu">Chưa thêm ngày nghỉ. Lịch này chỉ dùng khi chưa có lịch nghỉ của công ty.</p>}
        </div>
      </FormSection>
      {canSave && <FormActions><Button type="submit" disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu cấu hình'}</Button></FormActions>}
    </form>
  );
}
