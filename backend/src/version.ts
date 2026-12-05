import { readFileSync } from 'node:fs';

interface PackageJson {
  version: string;
}

/** Phiên bản dịch vụ lấy từ package.json để tránh khai báo trùng lặp. */
export const SERVICE_VERSION: string = (
  JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as PackageJson
).version;
