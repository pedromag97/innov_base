// Marca da aplicação — muda aqui (ou via variáveis VITE_* no build) para
// rebrandar a plataforma para uma empresa. As cores estão em tailwind.config.js
// (brand/ink) e o logótipo é o SVG em Layout.jsx / Login.jsx.
export const BRAND = {
  name:     import.meta.env.VITE_APP_NAME     || 'FieldBase',
  tagline:  import.meta.env.VITE_APP_TAGLINE  || '',            // ex.: '+ Inovação'
  subtitle: import.meta.env.VITE_APP_SUBTITLE || 'Gestão de trabalhos de campo',
};
