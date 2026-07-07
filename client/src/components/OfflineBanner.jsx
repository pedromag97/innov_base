import { useEffect, useState } from 'react';

// Faixa fixa quando o dispositivo está sem ligação — importante no terreno,
// para a equipa saber que o que vê pode estar desatualizado e que submissões
// vão falhar até voltar a rede.
export default function OfflineBanner() {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); };
  }, []);

  if (online) return null;
  return (
    <div className="bg-amber-500 text-white text-center text-xs font-medium py-1.5 px-3">
      📡 Sem ligação — a mostrar os últimos dados conhecidos. Os retornos que submeteres ficam guardados e enviam-se sozinhos quando a rede voltar.
    </div>
  );
}
