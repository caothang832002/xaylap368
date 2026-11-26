// Màn hình 6.4: sổ bảo lãnh toàn công ty (theo phạm vi người dùng), lọc theo hạn, ngân hàng, loại.
import { useState } from 'react';
import { api } from '../api';
import { Field, Status, useLoad } from '../components/common';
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
      <h1>Sổ bảo lãnh</h1>
      <GuaranteeCreateForm onCreated={rows.reload} />
      <div className="toolbar">
        <Field label="Hết hạn trước ngày">
          <input type="date" value={filters.hetHanTruoc} onChange={(e) => setFilters({ ...filters, hetHanTruoc: e.target.value })} />
        </Field>
        <Field label="Ngân hàng">
          <select value={filters.nganHangId} onChange={(e) => setFilters({ ...filters, nganHangId: e.target.value })}>
            <option value="">Tất cả</option>
            {(banks.data ?? []).map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Loại">
          <select value={filters.loai} onChange={(e) => setFilters({ ...filters, loai: e.target.value })}>
            <option value="">Tất cả</option>
            {TYPES.map((t) => (
              <option key={t} value={t}>
                {label(t)}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Status state={rows}>{(list) => <GuaranteeTable rows={list} />}</Status>
    </section>
  );
}
