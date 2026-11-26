// Màn hình 6.4: sổ bảo lãnh toàn công ty (theo phạm vi người dùng), lọc theo hạn, ngân hàng, loại.
import { useState } from 'react';
import { api } from '../api';
import { Status, useLoad } from '../components/common';
import { Card, DateInput, PageHeader, SelectInput } from '../components/ui';
import { label } from '../format';
import { GuaranteeTable, type GuaranteeView } from './ContractPage';
import { GuaranteeCreateForm } from './CreateForms';

const TYPES = ['DU_THAU', 'THUC_HIEN_HD', 'TAM_UNG', 'BAO_HANH'];

export function guaranteeQuery(filters: { hetHanTruoc: string; nganHangId: string; loai: string }): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(filters)) if (v) params.set(k, v);
  const q = params.toString();
  return q ? `?${q}` : '';
}

export function GuaranteeBookPage() {
  const [filters, setFilters] = useState({ hetHanTruoc: '', nganHangId: '', loai: '' });
  const query = guaranteeQuery(filters);
  const rows = useLoad(() => api.get<(GuaranteeView & { bankId: string })[]>(`/bao-lanh${query}`), [query]);
  const banks = useLoad(() => api.get<{ id: string; name: string }[]>('/doi-tac?vaiTro=NGAN_HANG'), []);
  return (
    <section>
      <PageHeader title="Sổ bảo lãnh" />
      <GuaranteeCreateForm onCreated={rows.reload} />
      {/* GD-2 (docs/60 mục 3): hàng lọc nằm trong một thẻ, nhãn trên ô. */}
      <Card>
        <div className="ui-luoi-o">
          <DateInput label="Hết hạn trước ngày" value={filters.hetHanTruoc} onChange={(e) => setFilters({ ...filters, hetHanTruoc: e.target.value })} />
          <SelectInput label="Ngân hàng" value={filters.nganHangId} onChange={(e) => setFilters({ ...filters, nganHangId: e.target.value })}>
            <option value="">Tất cả</option>
            {(banks.data ?? []).map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </SelectInput>
          <SelectInput label="Loại" value={filters.loai} onChange={(e) => setFilters({ ...filters, loai: e.target.value })}>
            <option value="">Tất cả</option>
            {TYPES.map((t) => (
              <option key={t} value={t}>
                {label(t)}
              </option>
            ))}
          </SelectInput>
        </div>
      </Card>
      <Status state={rows}>{(list) => <GuaranteeTable rows={list} />}</Status>
    </section>
  );
}
