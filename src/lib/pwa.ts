import { registerSW } from 'virtual:pwa-register';

/**
 * O app fica guardado no aparelho (abre sem internet). Quando uma versão nova é publicada,
 * ela é baixada em segundo plano e o app avisa; a troca só acontece quando a pessoa clica.
 */
let applyUpdate: ((reload?: boolean) => Promise<void>) | null = null;

export function setupPwa() {
  if (import.meta.env.DEV || !('serviceWorker' in navigator)) return;
  applyUpdate = registerSW({
    onNeedRefresh() {
      window.dispatchEvent(new Event('fichario-nova-versao'));
    },
    onRegisteredSW(_url, reg) {
      // procura versão nova de hora em hora (o app pode ficar aberto por muito tempo no tablet)
      if (reg) setInterval(() => navigator.onLine && reg.update().catch(() => {}), 60 * 60 * 1000);
    },
  });
}

export const updateNow = () => applyUpdate?.(true);

/* ---- "Instalar app": o Chrome oferece o evento; guardamos para mostrar o botão nas Configurações ---- */
interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}
let deferred: InstallPrompt | null = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferred = e as InstallPrompt;
  window.dispatchEvent(new Event('fichario-instalavel'));
});
window.addEventListener('appinstalled', () => {
  deferred = null;
  window.dispatchEvent(new Event('fichario-instalavel'));
});

export const canInstall = () => !!deferred;
export const isInstalled = () => window.matchMedia('(display-mode: standalone)').matches;
export async function installApp() {
  if (!deferred) return false;
  await deferred.prompt();
  const { outcome } = await deferred.userChoice;
  deferred = null;
  window.dispatchEvent(new Event('fichario-instalavel'));
  return outcome === 'accepted';
}
