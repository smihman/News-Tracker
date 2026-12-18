import { Redirect } from 'expo-router';

/** Ancien onglet « Aujourd'hui » (liens, notifications d'anciennes versions) : désormais dans le Fil. */
export default function AujourdhuiRedirect() {
  return <Redirect href="/feed?vue=heures" />;
}
