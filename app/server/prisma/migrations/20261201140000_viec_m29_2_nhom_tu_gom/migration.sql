-- M29-2 (docs/62 mục 3.1, 4.1): một nhóm dự án, một nhóm phòng, một cuộc trò chuyện đang mở cho mỗi đối tượng.
-- NHOM vẫn được gắn projectId tùy chọn. Ràng buộc chỉ buộc đúng cột khi loại cuộc trò chuyện đòi cột đó.

ALTER TABLE "ChatConversation" ADD CONSTRAINT "ChatConversation_target_check" CHECK (
  ("kind" <> 'DU_AN' OR "projectId" IS NOT NULL)
  AND ("kind" <> 'DON_VI' OR "orgUnitId" IS NOT NULL)
  AND ("kind" <> 'DOI_TUONG' OR ("objectType" IS NOT NULL AND "objectId" IS NOT NULL))
);

CREATE UNIQUE INDEX "ChatConversation_du_an_project_key" ON "ChatConversation"("projectId") WHERE "kind" = 'DU_AN';
CREATE UNIQUE INDEX "ChatConversation_don_vi_unit_key" ON "ChatConversation"("orgUnitId") WHERE "kind" = 'DON_VI';
CREATE UNIQUE INDEX "ChatConversation_doi_tuong_open_key" ON "ChatConversation"("objectType", "objectId") WHERE "kind" = 'DOI_TUONG' AND "archivedAt" IS NULL;
