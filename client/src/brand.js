// Marca da aplicação — vem de shared/brand.js (fonte única com o servidor),
// configurada pelas variáveis VITE_APP_* no build (ver client/.env.example).
import { readBrand } from '../../shared/brand.js';

export const BRAND = readBrand(import.meta.env, ['VITE_APP_']);
