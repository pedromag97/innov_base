// Estados canónicos dos trabalhos — FONTE ÚNICA DE VERDADE (ESM).
//
// Usado por:
//   - cliente (pins do mapa + badges + dropdowns)   via import direto
//   - servidor (validação + cor KML)                 via import direto ("type":"module")
//
// `color` -> hex CSS usado na UI (pins/badges).
// `kml`   -> cor KML, formato aabbggrr (alfa, azul, verde, vermelho). Google Earth.
//
// Para adicionar/renomear um estado, edita SÓ este ficheiro.

export const STATES = [
  { code: 'A_FAZER',            label: 'A Fazer',            color: '#64748b', kml: 'ff8b7464' },
  { code: 'PENDENTE',           label: 'Pendente',           color: '#1d4ed8', kml: 'ffd2481d' },
  { code: 'RDV_AGENDADO',       label: 'Agendado',           color: '#a855f7', kml: 'fff755a8' },
  { code: 'NOK',                label: 'NOK',                color: '#dc2626', kml: 'ff2626dc' },
  { code: 'FEITO',              label: 'Feito',              color: '#16a34a', kml: 'ff4aa316' },
  { code: 'RETORNO_INCOMPLETO', label: 'Retorno Incompleto', color: '#d97706', kml: 'ff0677d9' },
  { code: 'ENTREGUE',           label: 'Entregue',           color: '#065f46', kml: 'ff465f06' },
];

export const STATE_CODES = STATES.map((s) => s.code);
export const STATE_BY_CODE = Object.fromEntries(STATES.map((s) => [s.code, s]));

// Motivos do estado PENDENTE (campo extra que só aparece quando estado = PENDENTE).
// Ajusta à realidade da empresa.
export const PENDENTE_MOTIVOS = [
  { code: 'AGUARDA_MATERIAL', label: 'Aguarda material' },
  { code: 'AGUARDA_CLIENTE',  label: 'Aguarda cliente' },
  { code: 'AGUARDA_ACESSO',   label: 'Aguarda acesso' },
  { code: 'AGENDAR',          label: 'Agendar visita' },
  { code: 'OUTRO',            label: 'Outro' },
];
export const MOTIVO_BY_CODE = Object.fromEntries(PENDENTE_MOTIVOS.map((m) => [m.code, m]));

export function isValidState(code) {
  return Object.prototype.hasOwnProperty.call(STATE_BY_CODE, code);
}

export function isValidMotivo(code) {
  return code == null || code === '' || Object.prototype.hasOwnProperty.call(MOTIVO_BY_CODE, code);
}

export function stateColor(code) {
  return (STATE_BY_CODE[code] || {}).color || '#6b7280'; // cinza fallback
}

export function stateLabel(code) {
  return (STATE_BY_CODE[code] || {}).label || code;
}

export function motivoLabel(code) {
  return (MOTIVO_BY_CODE[code] || {}).label || code || '';
}
