// VC-2: gợi ý tên tệp ngay khi đã chọn tệp. Chỉ GET cấu hình rồi so ở máy người dùng — không POST, để không làm lệch các bài đếm số lần gửi.
// Lỗi tải cấu hình (quy ước tắt ở máy chủ giả lập, hoặc chưa có) thì không hiện gì. Không lưu cấu hình trong bộ nhớ mô-đun.
import { useEffect, useState } from 'react';
import { api } from '../api';
import { Button, Notice } from '../components/ui';
import {
  checkFileName,
  type FileNameCheck,
  type FileNameConvention,
  type FileNameValues,
} from '../../../server/src/completion/file-naming';

export function renamedFile(file: File, name: string): File {
  return new File([file], name, { type: file.type, lastModified: file.lastModified });
}

export function FileNameHint({
  tenTep,
  values,
  onRename,
}: {
  tenTep: string | null;
  values?: FileNameValues;
  onRename?: (name: string) => void;
}) {
  const [convention, setConvention] = useState<FileNameConvention | null>(null);
  useEffect(() => {
    if (!tenTep) {
      setConvention(null);
      return;
    }
    let cancel = false;
    api
      .get<FileNameConvention>('/cau-hinh/quy-uoc-dat-ten-tep')
      .then((data) => {
        if (!cancel) setConvention(data);
      })
      .catch(() => {
        if (!cancel) setConvention(null);
      });
    return () => {
      cancel = true;
    };
  }, [tenTep]);
  if (!tenTep || !convention?.thuTu.length) return null;
  const check: FileNameCheck = checkFileName(convention, tenTep, values);
  if (check.khop || !check.canhBao) return null;
  return (
    <Notice passive tone="cho">
      {check.canhBao}
      {check.tenGoiY && <> Tên gợi ý: <strong>{check.tenGoiY}</strong>.</>}
      {onRename && check.tenGoiY && (
        <Button variant="chu" small onClick={() => onRename(check.tenGoiY!)}>Dùng tên gợi ý</Button>
      )}
    </Notice>
  );
}
