-- Việc M14-2c (docs/51 mục M14.4 "Nối các phân hệ"): duyệt thay đổi hợp đồng (M11) chuyển sang bộ luồng duyệt chung.
-- 1) Chép bước duyệt cũ ContractChangeApproval sang phiên duyệt (ApprovalRequest) và bước (ApprovalStep): mỗi lần trình một phiên.
--    Bảng cũ giữ nguyên để tra, phần mềm không ghi thêm. Phiên chép sang dùng "bảng mặc định" (policyId NULL, phiên bản 0), bậc 1.
--    - Các cấp: lần trình hiện tại lấy theo approvalPlan đã chụp; lần trình cũ lấy theo các bước đã có (cấp, vai trò).
--    - Trạng thái: có bước TRA_LAI → TRA_LAI; lần trình hiện tại đang CHO_DUYET → DANG_DUYET (cấp đang chờ = cấp nhỏ nhất chưa duyệt);
--      đủ mọi cấp → DA_DUYET; còn lại (hủy khi đang chờ duyệt) → HUY.
-- 2) Bước duyệt của bộ chung CHỈ THÊM: chặn sửa, xóa ở cơ sở dữ liệu (như ContractChangeApproval của M11).

INSERT INTO "ApprovalRequest" (
  "id", "docType", "docId", "round", "projectId", "contractId", "title", "amount", "values", "policyId", "policyVersion", "tierSeq", "levels",
  "status", "currentLevel", "levelStartedAt", "revision", "creatorId", "submittedById", "submittedAt", "submittedDate", "finishedAt", "cancelledById", "cancelReason"
)
SELECT
  gen_random_uuid(), 'THAY_DOI_HOP_DONG', c."id"::text, r.round, c."projectId", c."contractId", 'Thay đổi ' || c."number", c."proposedAmount",
  jsonb_build_object('giaHopDong', NULL, 'soNgay', c."proposedDays", 'nguonVon', NULL, 'donVi', NULL, 'nguoiLapId', c."createdById", 'loaiTruNguoiDuyet', '[]'::jsonb),
  NULL, 0, 1, lv.levels,
  st.status::"ApprovalRequestStatus",
  CASE WHEN st.status = 'DANG_DUYET' THEN (SELECT min(x) FROM unnest(cp.caps) AS x WHERE NOT (x = ANY (coalesce(s.approved_levels, '{}'::int[])))) END,
  CASE WHEN st.status = 'DANG_DUYET' THEN coalesce(s.last_approved_at, c."submittedAt", c."createdAt") ELSE coalesce(c."submittedAt", c."createdAt") END,
  s.n,
  c."createdById",
  coalesce(c."submittedById", c."createdById", s.first_user),
  coalesce(c."submittedAt", c."createdAt"),
  coalesce(c."submittedAt", c."createdAt")::date,
  CASE st.status WHEN 'TRA_LAI' THEN s.returned_at WHEN 'DA_DUYET' THEN s.last_approved_at WHEN 'HUY' THEN coalesce(c."cancelledAt", c."createdAt") END,
  CASE WHEN st.status = 'HUY' THEN c."cancelledById" END,
  CASE WHEN st.status = 'HUY' THEN coalesce(c."cancelReason", 'Hủy thay đổi khi đang chờ duyệt') END
FROM "ContractChange" c
CROSS JOIN LATERAL generate_series(1, c."approvalRound") AS r(round)
CROSS JOIN LATERAL (
  SELECT
    coalesce(bool_or(a."decision" = 'TRA_LAI'), false) AS returned,
    max(a."at") FILTER (WHERE a."decision" = 'TRA_LAI') AS returned_at,
    array_agg(DISTINCT a."level") FILTER (WHERE a."decision" = 'DUYET') AS approved_levels,
    max(a."at") FILTER (WHERE a."decision" = 'DUYET') AS last_approved_at,
    count(*)::int AS n,
    (array_agg(a."userId" ORDER BY a."at"))[1] AS first_user
  FROM "ContractChangeApproval" a
  WHERE a."changeId" = c."id" AND a."round" = r.round
) s
CROSS JOIN LATERAL (
  SELECT CASE
    WHEN r.round = c."approvalRound" AND jsonb_typeof(c."approvalPlan") = 'array' AND jsonb_array_length(c."approvalPlan") > 0 THEN (
      SELECT jsonb_agg(jsonb_build_object('cap', (e->>'cap')::int, 'vaiTro', jsonb_build_array(e->>'vaiTro'), 'phamVi', 'THEO_DU_AN', 'cach', 'MOT_NGUOI', 'soGioNhac', 24) ORDER BY (e->>'cap')::int)
      FROM jsonb_array_elements(c."approvalPlan") AS e
    )
    ELSE (
      SELECT coalesce(jsonb_agg(jsonb_build_object('cap', d."level", 'vaiTro', jsonb_build_array(d."requiredRole"), 'phamVi', 'THEO_DU_AN', 'cach', 'MOT_NGUOI', 'soGioNhac', 24) ORDER BY d."level"), '[]'::jsonb)
      FROM (SELECT DISTINCT ON (a."level") a."level", a."requiredRole" FROM "ContractChangeApproval" a WHERE a."changeId" = c."id" AND a."round" = r.round ORDER BY a."level", a."at") d
    )
  END AS levels
) lv
CROSS JOIN LATERAL (SELECT coalesce((SELECT array_agg((x->>'cap')::int) FROM jsonb_array_elements(lv.levels) AS x), '{}'::int[]) AS caps) cp
CROSS JOIN LATERAL (
  SELECT CASE
    WHEN s.returned THEN 'TRA_LAI'
    WHEN r.round = c."approvalRound" AND c."status" = 'CHO_DUYET' THEN 'DANG_DUYET'
    WHEN cardinality(cp.caps) > 0 AND cp.caps <@ coalesce(s.approved_levels, '{}'::int[]) THEN 'DA_DUYET'
    ELSE 'HUY'
  END AS status
) st
WHERE c."approvalRound" > 0
  AND coalesce(c."submittedById", c."createdById", s.first_user) IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "ApprovalRequest" q WHERE q."docType" = 'THAY_DOI_HOP_DONG' AND q."docId" = c."id"::text AND q."round" = r.round);

INSERT INTO "ApprovalStep" ("id", "requestId", "projectId", "level", "decision", "userId", "onBehalfOfId", "delegationId", "comment", "decidedAt")
SELECT gen_random_uuid(), q."id", a."projectId", a."level", a."decision"::text::"ApprovalDecision", a."userId", NULL, NULL, a."note", a."at"
FROM "ContractChangeApproval" a
JOIN "ApprovalRequest" q ON q."docType" = 'THAY_DOI_HOP_DONG' AND q."docId" = a."changeId"::text AND q."round" = a."round";

-- Bước duyệt của bộ luồng duyệt chung CHỈ THÊM (docs/51 mục M14.3 "Không sửa, không xóa").
CREATE OR REPLACE FUNCTION "approval_step_chi_them"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Bước duyệt chỉ được thêm, không sửa, không xóa.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "ApprovalStep_chi_them" BEFORE UPDATE OR DELETE ON "ApprovalStep" FOR EACH ROW EXECUTE FUNCTION "approval_step_chi_them"();
