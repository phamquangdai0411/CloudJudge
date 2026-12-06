import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { Ajv2020, type ValidateFunction } from 'ajv/dist/2020.js';
import addFormatsModule, { type FormatsPlugin } from 'ajv-formats';

// ajv-formats là CommonJS: với module nodenext, hàm nằm ở .default
const addFormats = (addFormatsModule as unknown as { default: FormatsPlugin }).default;

/** Thư mục contracts/ ở gốc repo (src/services hoặc dist/services -> ../../../contracts). Image đặt ở /app/contracts. */
export function defaultContractsDir(): string {
  return fileURLToPath(new URL('../../../contracts', import.meta.url));
}

export interface ContractValidators {
  job: ValidateFunction;
  result: ValidateFunction;
}

/** Kiểm tra message theo JSON Schema dùng chung với Worker (ADR-06, docs/worker-contract.md). */
export function loadContracts(dir: string = defaultContractsDir()): ContractValidators {
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  addFormats(ajv);
  const read = (name: string) => JSON.parse(readFileSync(join(dir, name), 'utf8')) as object;
  return {
    job: ajv.compile(read('grading-job.schema.json')),
    result: ajv.compile(read('grading-result.schema.json')),
  };
}

export function describeErrors(validate: ValidateFunction): string {
  return (validate.errors ?? [])
    .slice(0, 5)
    .map((e) => `${e.instancePath || '/'} ${e.message ?? ''}`.trim())
    .join('; ');
}
