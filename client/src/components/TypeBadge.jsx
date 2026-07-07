// Badge do tipo de trabalho. Como os tipos são definidos por cada empresa
// (catálogo por departamento), a cor é atribuída de forma determinística a
// partir do nome do tipo — o mesmo tipo tem sempre a mesma cor.
const PALETTE = [
  ['bg-emerald-600 text-white', '#059669'],
  ['bg-blue-600 text-white',    '#2563eb'],
  ['bg-orange-600 text-white',  '#ea580c'],
  ['bg-indigo-600 text-white',  '#4f46e5'],
  ['bg-teal-600 text-white',    '#0d9488'],
  ['bg-rose-600 text-white',    '#e11d48'],
  ['bg-cyan-600 text-white',    '#0891b2'],
  ['bg-lime-600 text-white',    '#65a30d'],
  ['bg-violet-600 text-white',  '#7c3aed'],
  ['bg-amber-500 text-amber-950','#f59e0b'],
  ['bg-sky-600 text-white',     '#0284c7'],
  ['bg-fuchsia-600 text-white', '#c026d3'],
];

function idx(tipo) {
  const t = String(tipo || '');
  let h = 0;
  for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) >>> 0;
  return h % PALETTE.length;
}

export function typeColorClass(tipo) {
  if (!tipo) return 'bg-slate-700 text-white';
  return PALETTE[idx(tipo)][0];
}

// Cor hex do tipo (para o mapa/Leaflet). null quando não há tipo.
export function typeHex(tipo) {
  if (!tipo) return null;
  return PALETTE[idx(tipo)][1];
}

export default function TypeBadge({ tipo }) {
  if (!tipo) return null;
  return (
    <span className={`rounded text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 ${typeColorClass(tipo)}`}>
      {tipo}
    </span>
  );
}

// A legenda de tipos no mapa fica vazia por defeito (os tipos são da empresa).
// Podes preencher com os teus tipos principais se quiseres uma legenda fixa.
export const TYPE_LEGEND = [];
