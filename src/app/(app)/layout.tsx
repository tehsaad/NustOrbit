import { requireUser } from "@/server/auth/session";
import { getPrefs } from "@/server/prefs";
import { shouldAskForConsent } from "@/server/consent";
import { AppShell } from "@/components/shell/app-shell";
import { DataConsentDialog } from "@/components/privacy/data-consent";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const prefs = await getPrefs(user.id);
  return (
    <AppShell user={{ name: user.name, email: user.email }}>
      {children}
      {shouldAskForConsent(prefs) ? <DataConsentDialog initiallyOpen /> : null}
    </AppShell>
  );
}
