-- CAM-1 (docs/75): loại sự kiện cảnh báo khói, lửa (KHOI_LUA) và kết quả xác nhận có cháy (CO_CHAY).
ALTER TYPE "CameraEventKind" ADD VALUE 'KHOI_LUA';
ALTER TYPE "SafetyObservationOutcome" ADD VALUE 'CO_CHAY';
