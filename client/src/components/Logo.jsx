import { BRAND } from '../brand.js';

// Logótipo da marca: a imagem de VITE_APP_LOGO (ex.: /logo.png em
// client/public) ou, sem ela, o símbolo neutro na cor clara da marca.
export default function Logo({ className = 'h-6 w-6' }) {
  if (BRAND.logo) {
    return <img src={BRAND.logo} alt="" className={`${className} object-contain`} />;
  }
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <path d="M14 8 H54 V22 H28 V32 H14 Z" fill={BRAND.colorLight} />
      <path d="M54 26 V56 H14 V42 H40 V26 Z" fill={BRAND.colorLight} />
    </svg>
  );
}
