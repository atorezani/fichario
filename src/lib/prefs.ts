/** Preferências de tela guardadas no navegador (só conveniência: sem elas, usa o padrão). */
export function getPref(key: string, fallback: string) {
  try {
    return localStorage.getItem('fichario-' + key) ?? fallback;
  } catch {
    return fallback;
  }
}

export function setPref(key: string, value: string) {
  try {
    localStorage.setItem('fichario-' + key, value);
  } catch {
    /* sem armazenamento: só não lembra */
  }
}
