# Sinh ảnh 360 equirectangular (2:1) mẫu, giả lập: công trường cầu nhìn từ bờ sông, cùng một điểm đứng, hai ngày.
import numpy as np
from PIL import Image, ImageFilter
W, H = 4096, 2048
CAM = np.array([20.0, -20.0, 1.6], np.float32)
SUN = np.array([-0.45, -0.55, 0.70], np.float32); SUN /= np.linalg.norm(SUN)
lon = (np.arange(W, dtype=np.float32) + 0.5) / W * 2 * np.pi - np.pi + np.deg2rad(60)
lat = np.pi / 2 - (np.arange(H, dtype=np.float32) + 0.5) / H * np.pi
LON, LAT = np.meshgrid(lon, lat)
D = np.stack([np.cos(LAT) * np.cos(LON), np.cos(LAT) * np.sin(LON), np.sin(LAT)], -1).astype(np.float32)
rng = np.random.default_rng(368)

def noise(shape, scale):
    small = rng.random((max(2, shape[0] // scale), max(2, shape[1] // scale))).astype(np.float32)
    return np.asarray(Image.fromarray((small * 255).astype(np.uint8)).resize((shape[1], shape[0]), Image.BICUBIC), np.float32) / 255

def box(lo, hi, rgb):
    return (np.array(lo, np.float32), np.array(hi, np.float32), np.array(rgb, np.float32))

def scene(day):
    b = []
    BT = (0.70, 0.70, 0.68); MONG = (0.55, 0.54, 0.52); DAM = (0.80, 0.78, 0.74); MAT = (0.40, 0.41, 0.43)
    b.append(box((-1.5, -6, -2), (1.5, 6, 9.5), BT))                     # mố M1
    b.append(box((112.5, -6, -2), (115.5, 6, 9.5), BT))                  # mố M2
    for x in (38.0, 76.0):
        b.append(box((x - 3, -5, -2), (x + 3, 5, 0.3), MONG))           # bệ
        h = 8.0 if day == 2 or x == 38.0 else 4.5
        b.append(box((x - 0.9, -2, 0.3), (x + 0.9, 2, h), BT))          # thân trụ
        if day == 2 or x == 38.0:
            b.append(box((x - 1.1, -6, 8.0), (x + 1.1, 6, 9.5), BT))     # xà mũ
        else:
            b.append(box((x - 1.6, -2.6, 0.3), (x + 1.6, -2.4, 4.5), (0.85, 0.62, 0.20)))   # giàn giáo
            b.append(box((x - 1.6, 2.4, 0.3), (x + 1.6, 2.6, 4.5), (0.85, 0.62, 0.20)))
    if day == 2:
        for y in (-4.8, -2.4, 0.0, 2.4, 4.8):
            b.append(box((0.3, y - 0.45, 9.5), (37.7, y + 0.45, 11.25), DAM))   # dầm nhịp 1
        b.append(box((0.3, -6, 11.25), (37.7, 6, 11.45), MAT))
    b.append(box((8, -42, 0), (14, -39.5, 2.6), (0.93, 0.78, 0.22)))     # lán trại (container)
    b.append(box((15, -42, 0), (21, -39.5, 2.6), (0.30, 0.55, 0.80)))
    b.append(box((30, -34, 0), (34, -31, 1.2), (0.45, 0.40, 0.33)))      # bãi vật liệu
    for i in range(16):                                                    # hàng cây phía xa
        x = -40 + i * 12 + rng.random() * 4
        b.append(box((x, 70, 0), (x + 6, 76, 6 + rng.random() * 5), (0.20, 0.38, 0.18)))
    return b

def render(day):
    sky_t = np.clip(D[..., 2], 0, 1)
    sky = (1 - sky_t[..., None]) * np.array([0.82, 0.88, 0.94], np.float32) + sky_t[..., None] * np.array([0.33, 0.55, 0.85], np.float32)
    sun_glow = np.clip((D @ SUN), 0, 1) ** 400
    img = sky + sun_glow[..., None] * np.array([1.0, 0.95, 0.8], np.float32)
    cloud = np.asarray(Image.fromarray((noise((H, W), 256) * noise((H, W), 90) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(18)), np.float32) / 255 * 1.6
    img = img + (np.clip(cloud - 0.30, 0, 1) * 1.4 * (D[..., 2] > 0.02))[..., None] * 0.6
    tbest = np.full((H, W), np.inf, np.float32)
    # mặt đất z=0 và sông (x 30..90) thấp hơn
    with np.errstate(divide='ignore', invalid='ignore'):
        tg = np.where(D[..., 2] < -1e-4, -CAM[2] / D[..., 2], np.inf)
    P = CAM + D * tg[..., None]
    river = (P[..., 0] > 30) & (P[..., 0] < 90) & np.isfinite(tg)
    dirt = np.array([0.55, 0.45, 0.33], np.float32) * (0.75 + 0.5 * noise((H, W), 8)[..., None])
    grass = (np.abs(P[..., 1]) > 55)
    dirt = np.where(grass[..., None], np.array([0.30, 0.45, 0.22], np.float32) * (0.8 + 0.4 * noise((H, W), 6)[..., None]), dirt)
    water = np.array([0.20, 0.38, 0.45], np.float32) * 0.8 + sky * 0.35
    ground = np.where(river[..., None], water, dirt)
    fog = 1 - np.exp(-np.nan_to_num(tg, posinf=1e4) / 600)
    ground = ground * (1 - fog[..., None]) + np.array([0.80, 0.85, 0.90], np.float32) * fog[..., None]
    hit = np.isfinite(tg)
    img = np.where(hit[..., None], ground, img); tbest = np.where(hit, tg, tbest)
    inv = np.where(np.abs(D) < 1e-6, 1e6, 1 / D)
    for lo, hi, rgb in scene(day):
        t1 = (lo - CAM) * inv; t2 = (hi - CAM) * inv
        tmin = np.minimum(t1, t2); tmax = np.maximum(t1, t2)
        tn = tmin.max(-1); tf = tmax.min(-1)
        ok = (tn <= tf) & (tn > 0) & (tn < tbest)
        if not ok.any(): continue
        axis = tmin.argmax(-1)
        n = np.zeros_like(D); idx = np.arange(3)
        sign = -np.sign(D)
        for a in range(3):
            n[..., a] = np.where(axis == a, sign[..., a], 0)
        lam = np.clip(n @ SUN, 0, 1) * 0.75 + 0.35
        col = rgb * lam[..., None] * (0.92 + 0.16 * noise((H, W), 4)[..., None])
        f = 1 - np.exp(-tn / 600)
        col = col * (1 - f[..., None]) + np.array([0.80, 0.85, 0.90], np.float32) * f[..., None]
        img = np.where(ok[..., None], col, img); tbest = np.where(ok, tn, tbest)
    out = Image.fromarray((np.clip(img, 0, 1) ** (1 / 1.1) * 255).astype(np.uint8)).filter(ImageFilter.SMOOTH)
    return out

for day, name in ((1, 'diem-1-ngay-2026-11-20-gia-lap.jpg'), (2, 'diem-1-ngay-2026-12-08-gia-lap.jpg')):
    render(day).save('/home/claude/mau-bim-360/' + name, quality=88)
    print(name)
