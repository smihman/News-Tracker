// Tâche d'arrière-plan (Android WorkManager via expo-background-task) : alertes « Mes actions ».
// Ce module est importé par le point d'entrée (index.ts) : la tâche doit être définie au niveau
// global, avant le rendu, car Android peut lancer l'app en arrière-plan sans afficher d'écran.
import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';

import { checkTickerAlerts } from './tickers';

export const TICKER_TASK = 'kiosque-ticker-alerts';

TaskManager.defineTask(TICKER_TASK, async () => {
  try {
    await checkTickerAlerts();
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

/** Active ou coupe la vérification (environ toutes les heures ; Android décide du moment exact). */
export async function setTickerAlertsTask(enabled: boolean): Promise<void> {
  const registered = await TaskManager.isTaskRegisteredAsync(TICKER_TASK);
  if (enabled && !registered) await BackgroundTask.registerTaskAsync(TICKER_TASK, { minimumInterval: 60 });
  if (!enabled && registered) await BackgroundTask.unregisterTaskAsync(TICKER_TASK);
}
