// Ouverture de l'app par une notification touchée (launch.web.ts : rien sur le site).
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';

import { openLink } from './actions';

let lastHandled = '';

/**
 * Toucher une notification ouvre l'écran indiqué (ex. alerte d'action → Finance) ;
 * une alerte info ouvre en plus l'article de référence.
 */
function openFromNotification(response: Notifications.NotificationResponse | null, toolbarColor: string) {
  if (!response) return;
  // La même notification peut arriver par les deux voies (lancement et écouteur) : une seule ouverture
  const id = response.notification.request.identifier;
  if (id === lastHandled) return;
  lastHandled = id;
  const data = response.notification.request.content.data ?? {};
  const url = data.url;
  // '/essentiel' : ancienne adresse de L'essentiel (rappels programmés avant la v1.0.15)
  if (typeof url === 'string' && url.startsWith('/')) router.navigate((url === '/essentiel' ? '/' : url) as never);
  if (typeof data.article === 'string' && /^https?:\/\//.test(data.article)) void openLink(data.article, toolbarColor);
  // Traitée : on l'oublie, sinon elle serait rejouée au prochain lancement
  Notifications.clearLastNotificationResponse();
}

/** À appeler une fois au lancement ; renvoie la fonction d'arrêt. */
export function listenNotificationTaps(toolbarColor: string): () => void {
  // Lancement par une notification : on attend que la navigation soit prête
  const launch = Notifications.getLastNotificationResponse();
  const timer = setTimeout(() => openFromNotification(launch, toolbarColor), 250);
  const sub = Notifications.addNotificationResponseReceivedListener((r) => openFromNotification(r, toolbarColor));
  return () => {
    clearTimeout(timer);
    sub.remove();
  };
}
