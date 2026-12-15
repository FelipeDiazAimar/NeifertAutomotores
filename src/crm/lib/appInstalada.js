/** true si el CRM se abrió como app instalada (PWA de WhatsApp en el celular), no en el navegador. */
export const APP_INSTALADA =
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true)
