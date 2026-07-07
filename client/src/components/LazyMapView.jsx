import { lazy, Suspense } from 'react';

// Carrega o Leaflet (≈150 KB) só quando o mapa entra no ecrã — o resto da app
// arranca sem esperar por ele.
const MapView = lazy(() => import('./MapView.jsx'));

export default function LazyMapView(props) {
  return (
    <Suspense fallback={
      <div className="h-full w-full grid place-items-center bg-slate-100 text-sm text-slate-400">
        A carregar o mapa…
      </div>
    }>
      <MapView {...props} />
    </Suspense>
  );
}
