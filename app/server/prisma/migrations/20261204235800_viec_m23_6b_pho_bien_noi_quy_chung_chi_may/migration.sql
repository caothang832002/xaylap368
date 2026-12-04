-- M23-6b (docs/56 mục 3.6, 10; docs/49): phổ biến nội quy theo dự án; chứng chỉ vận hành máy của công nhân về bảng chứng chỉ chung.

-- Khóa phổ biến nội quy công trường của một dự án (mỗi dự án một khóa).
ALTER TABLE "TrainingCourse" ADD COLUMN "projectId" UUID;
CREATE UNIQUE INDEX "TrainingCourse_projectId_key" ON "TrainingCourse"("projectId");

-- Buổi đào tạo sinh từ buổi họp đầu ca có cờ phổ biến nội quy.
ALTER TABLE "TrainingSession" ADD COLUMN "safetyBriefingId" UUID;
CREATE UNIQUE INDEX "TrainingSession_safetyBriefingId_key" ON "TrainingSession"("safetyBriefingId");

-- Chuyển chứng chỉ vận hành máy đang ghi ở Worker.certificates ([{ loaiMay, so, hetHan }]) sang EmployeeCertificate (chủ thể công nhân).
-- Mã loại 'VAN_HANH_MAY' là mã mặc định của cấu hình nhân sự; phần đọc PL-54 lấy mọi chứng chỉ có loại máy, không phụ thuộc mã loại.
INSERT INTO "EmployeeCertificate" ("id", "workerId", "certType", "machineType", "number", "expiryDate", "source", "note", "createdAt", "updatedAt")
SELECT gen_random_uuid(), w."id", 'VAN_HANH_MAY', btrim(c->>'loaiMay'), NULLIF(btrim(coalesce(c->>'so', '')), ''),
       CASE WHEN coalesce(c->>'hetHan', '') ~ '^\d{4}-\d{2}-\d{2}$' THEN (c->>'hetHan')::date ELSE NULL END,
       'NHAP_TAY', 'Chuyển từ danh sách công nhân (M23-6b)', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "Worker" w
CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(w."certificates") = 'array' THEN w."certificates" ELSE '[]'::jsonb END) AS c
WHERE jsonb_typeof(c) = 'object' AND btrim(coalesce(c->>'loaiMay', '')) <> '';

ALTER TABLE "Worker" DROP COLUMN "certificates";
