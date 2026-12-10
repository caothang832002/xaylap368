// SX-12b (docs/73 mục SX-12): Quản trị → Lưu tệp — xem kho tệp đang dùng (thư mục hay kho S3 tại máy chủ công ty), lỗi cấu hình,
// tiến độ chép tệp cũ lên S3, nút Kiểm tra kết nối. Cấu hình đặt bằng biến môi trường của máy chủ (người cài làm), màn hình chỉ xem.
// Quyền LUU_TEP_CAU_HINH (mặc định chỉ quản trị); máy chủ kiểm lại. Không bao giờ hiện khóa truy cập.
import { useState } from 'react';
import { api } from '../api';
import { copyProgressText, probeText, statusRows, type FileStoreStatusView, type ProbeResult } from '../admin/file-store-model';
import { ActionButton, Status, useLoad } from '../components/common';
import { Card, DataTable, Notice, type Column } from '../components/ui';
import { formatDateTime } from '../admin/model';

export function FileStoreAdminTab() {
  const state = useLoad(() => api.get<FileStoreStatusView>('/quan-tri/luu-tep'), []);
  const [probe, setProbe] = useState<ProbeResult | null>(null);

  return (
    <Status state={state}>
      {(s) => {
        const columns: Column<{ label: string; value: string }>[] = [
          { key: 'label', header: 'Mục', render: (r) => r.label },
          { key: 'value', header: 'Giá trị', wide: true, render: (r) => r.value },
        ];
        return (
          <>
            <Card
              title="Nơi lưu tệp"
              actions={
                s.kieu === 'S3' ? (
                  <ActionButton variant="phu" action={() => api.post<ProbeResult>('/quan-tri/luu-tep/kiem-tra', {})} onDone={(r) => setProbe(r as ProbeResult)}>
                    Kiểm tra kết nối
                  </ActionButton>
                ) : undefined
              }
            >
              <p>{s.moTa}</p>
              <DataTable caption="Cấu hình kho tệp" columns={columns} rows={statusRows(s)} rowKey={(r) => r.label} empty={{ title: 'Chưa có thông tin.' }} />
              {s.loiCauHinh.length > 0 && (
                <Notice tone="loi" title="Cấu hình chưa đúng:">
                  {s.loiCauHinh.join(' ')}
                </Notice>
              )}
              {probe && <Notice tone={probe.dat ? 'dat' : 'loi'}>{probeText(probe)}</Notice>}
              <Notice tone="tin" passive>
                Kiểu lưu và khóa truy cập đặt bằng biến môi trường trên máy chủ (FILE_STORE, S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY…), do người cài máy chủ làm.
              </Notice>
            </Card>
            {s.kieu === 'S3' && (
              <Card title="Chép tệp cũ lên kho S3">
                <p>{copyProgressText(s.chepLenS3)}</p>
                {s.chepLenS3?.capNhatLuc && <p>Cập nhật lúc {formatDateTime(s.chepLenS3.capNhatLuc)}.</p>}
                {s.chepLenS3 && s.chepLenS3.cacLoi.length > 0 && (
                  <Notice tone="loi" title="Tệp chưa chép được:">
                    {s.chepLenS3.cacLoi.map((e) => `${e.key} (${e.loi})`).join('; ')}
                  </Notice>
                )}
                <Notice tone="tin" passive>
                  Người cài máy chủ chạy lệnh <code>npm run luu-tep:chep-len-s3 -w app/server</code>; tệp đã có trên kho thì bỏ qua, chạy lại không chép trùng.
                </Notice>
              </Card>
            )}
          </>
        );
      }}
    </Status>
  );
}
