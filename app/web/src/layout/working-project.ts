// M26-2: dự án đang chọn trên thanh trên, để trang Hôm nay lấy nút làm nhanh đúng dự án đó.
import { createContext, useContext } from 'react';

export const WORKING_PROJECT_KEY = 'xaylap368.du-an-dang-lam';

export const WorkingProjectContext = createContext<string | null>(null);

export function useWorkingProject(): string | null {
  return useContext(WorkingProjectContext);
}

export function readWorkingProject(): string | null {
  try {
    return localStorage.getItem(WORKING_PROJECT_KEY);
  } catch {
    return null;
  }
}
