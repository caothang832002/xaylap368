-- Việc M28-7 (docs/61 mục 3.8, 4.8): tìm hồ sơ — nhật ký tìm và hàm bỏ dấu tiếng Việt dùng trong câu truy vấn tìm.

-- Hàm bỏ dấu, chữ thường cho tiếng Việt (dạng dựng sẵn NFC). Không dùng phần mở rộng unaccent: hàm này IMMUTABLE, không cần
-- quyền tạo phần mở rộng trên máy chủ của 368, và cho đúng kết quả như hàm foldVietnamese ở máy chủ ứng dụng (cột textFolded của M28-6).
CREATE OR REPLACE FUNCTION "xl_vn_fold"(t TEXT) RETURNS TEXT
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT lower(translate(coalesce(t, ''), 'àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬÈÉẺẼẸÊỀẾỂỄỆÌÍỈĨỊÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢÙÚỦŨỤƯỪỨỬỮỰỲÝỶỸỴĐ', 'aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyydaaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd'))
$$;

-- Chữ đưa vào tsvector: bỏ dấu, chữ thường, mọi ký tự không phải chữ cái a–z, chữ số thay bằng khoảng trắng — để "12/2026/CV-368",
-- "ten-tep.pdf" tách thành từng từ như phía máy chủ ứng dụng tách câu hỏi (bộ tách `simple` sẽ coi chúng là đường dẫn tệp).
CREATE OR REPLACE FUNCTION "xl_search_text"(t TEXT) RETURNS TEXT
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT regexp_replace("xl_vn_fold"(t), '[^a-z0-9]+', ' ', 'g')
$$;

-- Cột tìm của chữ theo trang (M28-6) tách từ theo cùng quy tắc.
DROP INDEX "FileTextPage_searchVector_idx";
ALTER TABLE "FileTextPage" DROP COLUMN "searchVector";
ALTER TABLE "FileTextPage" ADD COLUMN "searchVector" tsvector GENERATED ALWAYS AS (to_tsvector('simple', regexp_replace("textFolded", '[^a-z0-9]+', ' ', 'g'))) STORED;
CREATE INDEX "FileTextPage_searchVector_idx" ON "FileTextPage" USING GIN ("searchVector");

-- CreateTable
CREATE TABLE "DocumentSearchLog" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "query" TEXT NOT NULL,
    "filters" JSONB NOT NULL,
    "provider" TEXT,
    "parserInput" JSONB,
    "resultCount" INTEGER NOT NULL,
    "results" JSONB NOT NULL,
    "feedback" BOOLEAN,
    "feedbackAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocumentSearchLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DocumentSearchLog_userId_createdAt_idx" ON "DocumentSearchLog"("userId", "createdAt");
