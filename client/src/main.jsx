import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { registerSW } from 'virtual:pwa-register';
import { AuthProvider } from './auth/AuthContext.jsx';
import App from './App.jsx';
import './index.css';

// Atualização do PWA. Numa SPA o browser só reverifica o service worker quando
// há uma navegação real — e o React Router nunca navega. Sem isto, browsers
// agressivos (Brave) ficam presos numa versão antiga. Forçamos a verificação
// periodicamente, ao voltar a foco e ao recuperar rede; em autoUpdate, mal
// encontra versão nova, aplica-a e recarrega sozinho.
registerSW({
  immediate: true,
  onRegisteredSW(_swUrl, r) {
    if (!r) return;
    const check = () => r.update().catch(() => {});
    setInterval(check, 60 * 1000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
    window.addEventListener('online', check);
  },
});

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>
);
