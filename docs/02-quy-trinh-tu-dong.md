# Quy trình làm việc tự động

Dành cho phiên Claude chạy theo lịch. Không có người trực; không hỏi lại, tự quyết theo đặc tả và ghi lại quyết định.

## Hai luồng chạy song song (từ 27/11)
Có hai phiên chạy theo lịch, mỗi phiên một làn riêng để không giẫm chân nhau:

- **Luồng A — lập trình** (chạy mỗi giờ, phút 57): chỉ nhận các việc có mã **không** bắt đầu bằng `DS-`. Bỏ qua hẳn các dòng `DS-` (kể cả khi chúng đang `DANG-LAM`).
- **Luồng B — soạn đặc tả** (chạy mỗi giờ, phút 27): chỉ nhận các việc có mã bắt đầu bằng `DS-`. Bỏ qua hẳn các dòng khác.

Mọi bước bên dưới hiểu là **trong làn của mình**: bước 2 và 3 chỉ xét việc `DANG-LAM` thuộc làn mình; bước 4 nhận việc `CHO` đầu tiên thuộc làn mình. Việc của làn kia đang `DANG-LAM` không phải lý do để dừng.

Luồng B chỉ được:
- tạo tệp đặc tả mới `docs/47`–`docs/59` và `docs/61`–`docs/69` theo đúng việc DS đang làm;
- thêm dòng việc mới vào **cuối** bảng `docs/01-hang-doi-viec.md` và sửa dòng DS của mình;
- thêm đề xuất mới vào bảng đề xuất của `docs/10-yeu-cau-phap-ly.md` (trạng thái pháp lý chỉ là `CHUA-DOI-CHIEU` hoặc `GPT-DE-XUAT`).

Luồng B **không** sửa `app/`, `tests/`, `scripts/`, `deploy/`, `.github/`, `docs/60`, các đặc tả đã có (`docs/40`–`docs/46`) và các dòng việc không phải DS. Thấy đặc tả cũ cần sửa thì ghi vào phần "Điểm cần sửa ở đặc tả khác" trong đặc tả mới, và thêm một dòng việc riêng cho luồng A.

Luồng B không cần chạy `npm ci` hay kiểm thử. Trước khi soạn, luồng B phải đọc mã và đặc tả liên quan đã có, để đặc tả mới dùng lại bảng, quyền, vai trò, module tiền, bộ quy tắc pháp lý, lớp AI và bộ thành phần giao diện đang có, không đặt ra cái trùng.

Mỗi việc con luồng B thêm vào hàng đợi phải đủ nhỏ cho luồng A làm xong trong một lần (dữ liệu và API một việc, màn hình một việc). Mỗi việc ghi rõ cột Đặc tả (tệp và mục) và trạng thái `CHO`. Mỗi lần chạy luồng B làm tối đa 2 việc DS. Gộp thẳng vào `main` một commit cho mỗi việc, tiêu đề `Việc DS-<số>: <nội dung>`.

## Luồng A2 — Claude Opus thứ hai (từ 04/12/2026, chủ dự án đồng ý)

- Chạy mỗi giờ phút 27, làm **cùng loại việc với luồng A** (việc không phải `DS-`, không có chữ làn C, D, S). Không kiểm nhánh `grok/*`, `agy/*` (việc đó của luồng A).
- Khi nhận việc, luồng A2 ghi chữ **`luồng A2`** ở đầu cột Ghi chú. Luồng A chỉ dừng khi có việc DANG-LAM của chính mình (không có chữ `luồng A2`); luồng A2 chỉ dừng khi có việc DANG-LAM có chữ `luồng A2`. Hai luồng không đụng vào việc đang làm của nhau.
- Cả hai luồng chỉ nhận việc mà các việc ghi sau chữ "Cần" đã XONG. Luồng A2 ưu tiên việc khác phân hệ với việc luồng A đang làm. Đẩy trạng thái DANG-LAM bị từ chối mà việc đã bị luồng khác nhận thì chọn việc kế tiếp.

## Làn C — Grok Build trên máy Windows của chủ dự án (từ 29/11)
- Grok chạy mỗi giờ (phút 12) bằng `deploy/windows/grok-lan-c.ps1`, nhận việc **đầu tiên có chữ `(Làn C)` trong cột Việc và trạng thái `CHO`**, làm trên nhánh `grok/<mã>` (lần làm lại thứ k: `grok/<mã>-l<k>`), đẩy nhánh đó lên. **Grok không bao giờ đẩy lên `main`, không sửa `docs/01`.** Còn nhánh `grok/*` nào chưa xử lý thì Grok chưa nhận việc mới. **Máy chủ của Claude không xóa được nhánh trên GitHub** (proxy chặn), nên đầu mỗi lượt máy Windows tự xóa nhánh Grok đã được xử lý: việc đã `XONG`, hoặc lần làm đó đã có ghi chú `Grok lần N không đạt` (chủ dự án đồng ý 29/11). Luồng A không cần xóa nhánh; không xóa được thì bỏ qua, không báo lỗi.
- **Luồng A không tự làm việc có `(Làn C)`** (bỏ qua như việc `DS-`), trừ khi việc đó đã ghi "Grok lần 2 không đạt" — khi đó luồng A xóa chữ `(Làn C)` và làm như việc thường.
- **Đầu mỗi lượt, luồng A kiểm nhánh `grok/*` trước khi nhận việc của mình** (mỗi lượt tối đa 1 nhánh, không tính vào số việc của lượt; **bỏ qua nhánh của việc đã `XONG` hoặc lần làm đã ghi không đạt** — đó là nhánh cũ chờ máy Windows dọn):
  1. Lấy nhánh, đưa lên trên `main` mới nhất (`git rebase origin/main`; vướng xung đột nhỏ thì tự gỡ).
  2. Đọc `GROK-BAO-CAO.md`, đối chiếu với đặc tả; chạy `bash scripts/kiem-thu-dam-may.sh`.
  3. **Đạt và đúng đặc tả:** xóa `GROK-BAO-CAO.md`, gộp squash vào `main` với tiêu đề `Việc <mã> (Grok làm, Claude kiểm): …`, đánh dấu `XONG`, ghi chú có tóm tắt báo cáo của Grok và số bài kiểm thử, xóa nhánh `grok/<mã>` trên GitHub.
  4. **Không đạt nhưng chỉ sai nhỏ** (sửa dưới khoảng 30 dòng): luồng A sửa luôn, rồi làm như bước 3.
  5. **Không đạt, sai nhiều hoặc làm lệch đặc tả:** không gộp; thêm vào cột Ghi chú `Grok lần N không đạt: <lý do một câu>`; xóa nhánh trên GitHub để Grok làm lại lần sau (Grok đọc lý do đó).
- Không bao giờ gộp mã của Grok mà chưa chạy đủ kiểm thử. Phần dính tiền và pháp lý (M4 thanh toán, tạm ứng, M11 thay đổi hợp đồng, bộ quy tắc pháp lý) không gắn `(Làn C)`.

## Làn D — Antigravity CLI (gói Google AI Ultra) trên cùng máy Windows (từ 30/11)
- Giống hệt làn C, chỉ khác: công cụ là Antigravity CLI (`agy`, đăng nhập tài khoản Google gói Ultra của chủ dự án), chạy mỗi giờ **phút 42** bằng `deploy/windows/agy-lan-d.ps1`, kho riêng `D:\xaylap368-agy`, cơ sở dữ liệu kiểm thử riêng `xaylap368_agy_kt`, nhận việc có chữ **`(Làn D)`**, nhánh **`agy/<mã>`** (làm lại: `agy/<mã>-l<k>`), báo cáo **`AGY-BAO-CAO.md`**, ghi chú không đạt là **`Agy lần N không đạt: …`**, tiêu đề gộp `Việc <mã> (Antigravity làm, Claude kiểm): …`. Máy Windows tự xóa nhánh `agy/*` đã xử lý như làn C.
- Luồng A không tự làm việc có `(Làn D)`, trừ khi đã ghi "Agy lần 2 không đạt" (khi đó xóa chữ `(Làn D)` và làm như việc thường).
- **Đầu mỗi lượt luồng A kiểm tối đa 1 nhánh `grok/*` và 1 nhánh `agy/*`** theo đúng 5 bước của làn C (không tính vào số việc của lượt). Nếu đã kiểm 2 nhánh thì lượt đó chỉ nhận thêm tối đa 1 việc của mình.
- Làn C và làn D nhận hai nhóm việc khác nhau, không gắn cả hai nhãn vào một việc. Phần tiền và pháp lý không gắn `(Làn D)`.

**Khi đẩy lên `main` bị từ chối** (luồng kia vừa đẩy): `git pull --rebase origin main`. Nếu vướng xung đột ở `docs/01` thì lấy bản của `main` rồi áp lại đúng các dòng của mình. Sau đó đẩy lại. Không bao giờ đẩy đè (`--force`) lên `main`.

## Mỗi lần chạy
1. Lấy `main` mới nhất. Đọc `CLAUDE.md`, tệp này, `docs/01-hang-doi-viec.md`.
2. Nếu có việc `DANG-LAM` nhận chưa quá 90 phút: phiên khác đang làm. **Dừng ngay**, không làm gì, báo một dòng.
3. Nếu có việc `DANG-LAM` nhận quá 90 phút: coi là phiên trước bị ngắt. Nếu có nhánh `viec-<mã>` trên kho thì tiếp tục từ nhánh đó, không thì làm lại. Ghi lại thời điểm nhận mới.
4. Nếu không: nhận việc `CHO` đầu tiên. Sửa trạng thái thành `DANG-LAM`, ghi thời điểm, commit và **đẩy lên `main` ngay** trước khi viết mã. Nếu đẩy bị từ chối vì `main` đã đổi: phiên khác vừa nhận, lấy lại `main` rồi quay về bước 2.
5. Làm việc trên nhánh `viec-<mã>`; đẩy nhánh lên kho mỗi khi xong một phần chạy được, để phiên sau tiếp tục được nếu bị ngắt.
6. Làm đúng đặc tả. Viết các bài kiểm thử bắt buộc của đặc tả thuộc việc đó, tên bài mang mã yêu cầu.
7. Chạy `bash scripts/kiem-thu-dam-may.sh` (kiểm tra kiểu, build, toàn bộ kiểm thử với PostgreSQL thật). **Chỉ gộp khi tất cả đạt.**
8. Gộp vào `main` thành một commit (squash), tiêu đề `Việc <mã>: <nội dung>`. Trong cùng commit: đổi trạng thái thành `XONG` kèm ghi chú một dòng (số bài kiểm thử, điều còn thiếu), cập nhật cột Lập trình và Kiểm thử trong `docs/10` nếu việc thuộc mã PL. Đẩy lên `main`. Xóa nhánh việc.
9. Nếu còn thời gian thì nhận việc kế tiếp, lặp lại từ bước 4. Mỗi lần chạy làm tối đa 2 việc.
10. Kết thúc: báo ngắn bằng tiếng Việt, lời lẽ cho người không làm kỹ thuật: đã xong việc gì, phần mềm làm thêm được gì, còn vướng gì.

## Ràng buộc kỹ thuật
- Máy chạy tự động không tải được lõi Prisma và không có Docker. Vì vậy: đặt `PRISMA_SCHEMA_ENGINE_BINARY=/bin/true` khi chạy `prisma generate` (tập lệnh kiểm thử đã làm sẵn); **không chạy được `prisma migrate dev`**, nên migration viết tay: tạo thư mục `app/server/prisma/migrations/<yyyymmddHHMMSS>_<ten>/migration.sql` đúng kiểu các migration đã có, khớp từng bảng, cột, chỉ mục, khóa ngoại với `schema.prisma`. Tập lệnh kiểm thử áp các tệp SQL này vào cơ sở dữ liệu sạch rồi mới chạy kiểm thử, nên lệch là lộ ngay.
- Bài kiểm thử cần cơ sở dữ liệu không được tự bỏ qua trong tập lệnh này; nếu thấy "skipped" tăng bất thường thì coi là hỏng.
- Giữ đúng cấu trúc và cách viết đang có: `app/server/src/<phân hệ>`, `tests/server`, `tests/web`, lớp lọc phạm vi dự án, che trường, module tiền, bộ quy tắc pháp lý. Đọc mã phân hệ gần nhất trước khi viết phân hệ mới.
- Nếu phiên có công cụ mở Pull Request và xem GitHub Actions thì dùng Pull Request và chờ Actions đạt rồi gộp; nếu không thì theo bước 7–8.

## Ràng buộc nội dung
- Quy tắc pháp lý chưa được pháp chế xác nhận chỉ `CANH_BAO`. **Không bao giờ tự bật `CHAN`**, không tự đổi trạng thái pháp lý lên `DA-DOI-CHIEU` hay `PHAP-CHE-XAC-NHAN`.
- Biểu mẫu nhà nước: dựng bố cục dạng cấu hình, ghi `CHUA-DOI-CHIEU`; không khẳng định là đúng mẫu.
- Không chờ tài liệu của 368: phần riêng của 368 (luồng duyệt, hạn mức, biểu mẫu riêng) làm dạng cấu hình với giá trị mặc định hợp lý.
- Chỉ dùng dữ liệu giả trong `data/gia-lap/`. Không đưa bí mật, khóa dịch vụ, dữ liệu thật vào kho. AI gọi dịch vụ ngoài: chỉ làm lớp trừu tượng và bản mặc định không gọi ra ngoài.
- Không chép giao diện, câu chữ của phần mềm thương mại.
- Thư viện mã nguồn mở: theo `docs/32-thu-vien-ma-nguon-mo.md`. Không thêm thư viện GPL, AGPL, SSPL vào sản phẩm; kiểm tệp LICENSE của đúng phiên bản trước khi thêm.
- Giao diện theo `docs/60-giao-dien.md`. Sau khi GD-2 xong, mọi màn hình mới phải dùng bộ thành phần trong `app/web/src/components/ui/` và biến trong `theme.css`; không viết kiểu dáng rời rạc.
- Không sửa tệp ngoài phạm vi việc, trừ sửa lỗi làm hỏng kiểm thử. Không sửa `deploy/` (triển khai bản chạy thử 368.bonben.us).

## Khi vướng
- Kiểm thử hỏng không sửa được sau 3 lần thử nghiêm túc: không gộp; đẩy nhánh, đổi trạng thái việc thành `VUONG` kèm lý do cụ thể, đẩy `main`, làm việc kế tiếp nếu không phụ thuộc.
- Việc quá lớn cho một lần chạy: làm phần lõi có kiểm thử, gộp, rồi thêm dòng việc mới ngay bên dưới cho phần còn lại.
- Việc "soạn đặc tả" (mã DS): viết đặc tả theo khuôn `docs/41`–`docs/46` (mục tiêu, dữ liệu, quy tắc, quyền, màn hình, kiểm thử, chia việc), rồi thêm các việc con vào cuối hàng đợi.

## Kiểm chéo giữa làn C và làn D, và làn S (Claude Sonnet) — từ 03/12/2026, chủ dự án đồng ý
- **Kiểm chéo:** đầu mỗi lượt, làn C (Grok) kiểm tối đa 1 nhánh `agy/*`, làn D (Antigravity) kiểm tối đa 1 nhánh `grok/*`, bằng `deploy/windows/kiem-cheo.ps1`. Tệp đó tự đưa nhánh lên trên main mới nhất, tự chặn vùng cấm, tự chạy `db:deploy`, `typecheck` và toàn bộ `npm test` trên cơ sở dữ liệu kiểm thử riêng; chỉ khi tất cả đạt mới nhờ AI của làn kiểm đọc đặc tả và phần thay đổi để cho ý kiến ĐẠT / KHÔNG ĐẠT (AI không được sửa tệp). Đạt: gộp gọn vào main, tiêu đề `Việc <mã> (<làn làm> làm, <làn kiểm> kiểm chéo): …`, đánh dấu XONG, xóa nhánh. Không đạt: ghi `Grok lần N không đạt: …` hoặc `Agy lần N không đạt: …` vào Ghi chú, xóa nhánh; lần 2 không đạt thì luồng A làm như việc thường. Lượt nào đã dùng để kiểm chéo thì làn đó không làm việc mới trong lượt ấy.
- Việc có chữ **`(Claude kiểm)`** trong dòng việc thì không kiểm chéo, luồng A kiểm như cũ. Phần tiền, thanh toán, pháp lý, phân quyền và dữ liệu riêng tư không giao làn C/D; nếu buộc phải giao thì phải ghi `(Claude kiểm)`.
- **Luồng A** chỉ kiểm nhánh `grok/*` hoặc `agy/*` khi việc đó có `(Claude kiểm)`, hoặc nhánh đã nằm chờ quá 3 giờ (kiểm chéo bị kẹt), hoặc xung đột khi đưa lên main. Luồng A không tự làm việc có `(Làn C)`, `(Làn D)`, `(Làn S)`.
- **Làn S:** phiên Claude chạy mô hình Sonnet mỗi giờ phút 27, chỉ nhận việc có chữ **`(Làn S)`** (việc dễ, không dính tiền, pháp lý, phân quyền), làm đúng quy trình như luồng A (nhận việc, nhánh `viec-<mã>`, kiểm thử bắt buộc, `bash scripts/kiem-thu-dam-may.sh` đạt mới gộp), tối đa 2 việc mỗi lượt. Làn S không kiểm nhánh của làn khác.

