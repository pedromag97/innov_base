// Marca da instalação — FONTE ÚNICA para servidor e cliente.
// Para instalar noutra empresa não se mexe no código: definem-se variáveis.
//
//   Cliente (no build):  VITE_APP_NAME, VITE_APP_COLOR, ...   (client/.env)
//   Servidor (runtime):  APP_NAME, APP_COLOR, ...             (server/.env)
//   O servidor também lê as VITE_APP_* — num deploy Docker basta um conjunto.
//
// Sem variáveis, fica a marca neutra "FieldBase".

export const BRAND_DEFAULT = {
  name: 'FieldBase',                          // nome curto (título, ícone da app, notificações, backups)
  tagline: '',                                // linha curta ao lado do nome (ex.: '+ Inovação')
  subtitle: 'Gestão de trabalhos de campo',   // descrição (login, manifesto da app)
  logo: '',                                   // URL de imagem (ex.: /logo.png em client/public); vazio = logótipo neutro
  color: '#4e8ca8',                           // cor principal (botões, destaques)
  colorDark: '#3d7391',
  colorLight: '#72aec9',
  ink: '#3e4c54',                             // barra de topo / fundo da app instalada
  inkDark: '#333f46',
};

const KEYS = {
  name: 'NAME', tagline: 'TAGLINE', subtitle: 'SUBTITLE', logo: 'LOGO',
  color: 'COLOR', colorDark: 'COLOR_DARK', colorLight: 'COLOR_LIGHT',
  ink: 'INK', inkDark: 'INK_DARK',
};

const HEX = /^#[0-9a-f]{6}$/i;

// env: process.env ou import.meta.env. prefixes: por ordem de preferência.
// Valor vazio = não definido (o Docker passa ARGs não definidos como "").
// Cores inválidas são ignoradas (ficam as de origem) — um erro de escrita no
// .env não pode deixar a app sem cores.
export function readBrand(env = {}, prefixes = ['APP_', 'VITE_APP_']) {
  const brand = { ...BRAND_DEFAULT };
  for (const [field, key] of Object.entries(KEYS)) {
    for (const p of prefixes) {
      const v = env?.[p + key];
      if (v == null || String(v).trim() === '') continue;
      const s = String(v).trim();
      if (/^(color|ink)/.test(field) && !HEX.test(s)) break;
      brand[field] = s;
      break;
    }
  }
  return brand;
}
