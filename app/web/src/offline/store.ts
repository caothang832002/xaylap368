// M29-7 (docs/62 mục 4.5, docs/41): phần lưu trong máy dùng chung cho nhật ký và tin nhắn.
// Nhật ký giữ nguyên tên kho `xaylap368-nhat-ky` / ngăn `anh` để ảnh đã lưu vẫn đọc được.
// Không đổi cách đọc ghi: khóa do máy sinh, ảnh là Blob, không có IndexedDB thì giữ trong bộ nhớ của phiên.

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface PhotoStore {
  put(key: string, blob: Blob): Promise<void>;
  get(key: string): Promise<Blob | null>;
  remove(key: string): Promise<void>;
}

/** Chuỗi JSON trong IndexedDB (hàng đợi tin, 50 tin gần đây). Không có IndexedDB thì dùng localStorage. */
export interface TextStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

function memoryStore(): KeyValueStore {
  const map = new Map<string, string>();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
}

/** Dùng localStorage khi có; trình duyệt chặn thì giữ tạm trong bộ nhớ của phiên. */
export function defaultStore(): KeyValueStore {
  const fallback = memoryStore();
  return {
    getItem: (k) => {
      try {
        return localStorage.getItem(k);
      } catch {
        return fallback.getItem(k);
      }
    },
    setItem: (k, v) => {
      try {
        localStorage.setItem(k, v);
      } catch {
        fallback.setItem(k, v);
      }
    },
    removeItem: (k) => {
      try {
        localStorage.removeItem(k);
      } catch {
        fallback.removeItem(k);
      }
    },
  };
}

export function memoryPhotoStore(): PhotoStore {
  const map = new Map<string, Blob>();
  return {
    put: async (k, b) => void map.set(k, b),
    get: async (k) => map.get(k) ?? null,
    remove: async (k) => void map.delete(k),
  };
}

export function memoryTextStore(): TextStore {
  const map = new Map<string, string>();
  return {
    get: async (k) => map.get(k) ?? null,
    set: async (k, v) => void map.set(k, v),
  };
}

/** localStorage, cùng cách dự phòng của nhật ký. */
export function localTextStore(): TextStore {
  const store = defaultStore();
  return {
    get: async (k) => store.getItem(k),
    set: async (k, v) => store.setItem(k, v),
  };
}

interface StoreMessages {
  open: string;
  io: string;
}

function openDatabase(name: string, stores: readonly string[], openError: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const store of stores) {
        if (!db.objectStoreNames.contains(store)) db.createObjectStore(store);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error(openError));
  });
}

function idbRun<T>(name: string, stores: readonly string[], storeName: string, mode: IDBTransactionMode, messages: StoreMessages, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDatabase(name, stores, messages.open).then(async (db) => {
    try {
      return await new Promise<T>((resolve, reject) => {
        const request = work(db.transaction(storeName, mode).objectStore(storeName));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error(messages.io));
      });
    } finally {
      db.close();
    }
  });
}

export function idbPhotoStore(name: string, stores: readonly string[], storeName: string, messages: StoreMessages): PhotoStore {
  const run = <T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>) => idbRun(name, stores, storeName, mode, messages, work);
  return {
    put: async (k, b) => void (await run('readwrite', (s) => s.put(b, k))),
    get: async (k) => (await run<Blob | undefined>('readonly', (s) => s.get(k) as IDBRequest<Blob | undefined>)) ?? null,
    remove: async (k) => void (await run('readwrite', (s) => s.delete(k))),
  };
}

export function idbTextStore(name: string, stores: readonly string[], storeName: string, messages: StoreMessages): TextStore {
  const run = <T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>) => idbRun(name, stores, storeName, mode, messages, work);
  return {
    get: async (k) => {
      const value = await run<string | undefined>('readonly', (s) => s.get(k) as IDBRequest<string | undefined>);
      return typeof value === 'string' ? value : null;
    },
    set: async (k, v) => void (await run('readwrite', (s) => s.put(v, k))),
  };
}

const DIARY_PHOTO_DB = 'xaylap368-nhat-ky';
const DIARY_PHOTO_STORE = 'anh';
const DIARY_MESSAGES: StoreMessages = {
  open: 'Không mở được kho ảnh trong máy.',
  io: 'Không đọc ghi được kho ảnh trong máy.',
};

/** Ảnh nhật ký trong IndexedDB. Không có IndexedDB thì giữ trong bộ nhớ của phiên. */
export function browserPhotoStore(): PhotoStore {
  if (typeof indexedDB === 'undefined') return memoryPhotoStore();
  return idbPhotoStore(DIARY_PHOTO_DB, [DIARY_PHOTO_STORE], DIARY_PHOTO_STORE, DIARY_MESSAGES);
}

const CHAT_DB = 'xaylap368-tin-nhan';
const CHAT_STORES = ['du-lieu', 'tep'] as const;
const CHAT_MESSAGES: StoreMessages = {
  open: 'Không mở được kho tin nhắn trong máy.',
  io: 'Không đọc ghi được kho tin nhắn trong máy.',
};

/** Hàng đợi và tin gần đây của tin nhắn. Cả hai ngăn tạo trong một lần mở kho. */
export function chatTextStore(): TextStore {
  if (typeof indexedDB === 'undefined') return localTextStore();
  return idbTextStore(CHAT_DB, CHAT_STORES, 'du-lieu', CHAT_MESSAGES);
}

export function chatFileStore(): PhotoStore {
  if (typeof indexedDB === 'undefined') return memoryPhotoStore();
  return idbPhotoStore(CHAT_DB, CHAT_STORES, 'tep', CHAT_MESSAGES);
}
