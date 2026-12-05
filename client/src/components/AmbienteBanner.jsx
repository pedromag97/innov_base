import { useEffect, useState } from 'react';

const BASE = import.meta.env.VITE_API_URL || '';
const TEXTO = {
  staging: 'AMBIENTE DE TESTES (staging) — dados fictícios',
  demo: 'DEMONSTRAÇÃO — dados fictícios, nada fica gravado',
  teste: 'AMBIENTE DE TESTES AUTOMÁTICOS',
};

// Faixa no topo quando a BD NÃO é de produção — ninguém confunde o staging
// ou a demo com a app real. Em produção não aparece nada.
export default function AmbienteBanner() {
  const [ambiente, setAmbiente] = useState(null);
  useEffect(() => {
    fetch(`${BASE}/api/ambiente`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setAmbiente(d?.ambiente || null))
      .catch(() => {});
  }, []);
  if (!ambiente || !TEXTO[ambiente]) return null;
  return (
    <div className="bg-amber-400 text-amber-950 text-center text-xs font-bold tracking-wide py-1 px-2">
      ⚠️ {TEXTO[ambiente]}
    </div>
  );
}
