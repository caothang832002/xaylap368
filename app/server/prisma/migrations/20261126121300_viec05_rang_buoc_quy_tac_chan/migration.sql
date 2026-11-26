-- PL-50, docs/40 mục 4.11 và docs/10: quy tắc chỉ được dùng cách xử lý CHAN khi pháp chế đã xác nhận.
-- Ràng buộc ở CSDL để không đường ghi nào (API, nhập tay, script) bật được CHAN cho quy tắc chưa xác nhận.
ALTER TABLE "LegalRule" ADD CONSTRAINT "LegalRule_chan_chi_khi_phap_che_xac_nhan"
  CHECK ("action" <> 'CHAN' OR "legalStatus" = 'PHAP_CHE_XAC_NHAN');
