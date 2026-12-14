// URL base da API — sobrescrita via -e BASE_URL=... na execução do k6
export const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000';
