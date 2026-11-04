// Getting ready for the first real companies, and watching how they do. Readiness only says
// whether a setting is present (never its value). The pilot numbers come from the stored
// campaigns: who replied, what was agreed, how much deciding took, what the AI cost.
import type { Run } from "./agent/schemas";
import { decisionsFor, estimateMinutes } from "./decisions";
import { kvList, kvSet } from "./kv";

type Text = { pl: string; en: string };
export type ReadinessItem = { id: string; ok: boolean; required: boolean; label: Text; what: Text; how: Text };

const has = (...names: string[]) => names.every((n) => Boolean(process.env[n]?.trim()));

/** What's connected in this installation, and what each piece enables. */
export function readiness(): ReadinessItem[] {
  const mail = has("MANAGED_MAIL_DOMAIN", "MANAGED_SMTP_HOST") || has("SMTP_HOST", "SMTP_USER", "SMTP_PASS");
  return [
    { id: "ai", ok: has("ANTHROPIC_API_KEY") || has("KIE_API_KEY"), required: true, label: { pl: "Klucz AI (kie.ai albo Anthropic)", en: "AI key (kie.ai or Anthropic)" }, what: { pl: "Prawdziwa analiza marek, dobór twórców, pisanie i negocjacje. Bez klucza działa tylko wersja pokazowa.", en: "Real brand analysis, creator search, writing and negotiation. Without it only the demo runs." }, how: { pl: "KIE_API_KEY (taniej) i/lub ANTHROPIC_API_KEY w ustawieniach środowiska.", en: "KIE_API_KEY (cheaper) and/or ANTHROPIC_API_KEY in the environment settings." } },
    { id: "ai_spare", ok: !has("KIE_API_KEY") || has("ANTHROPIC_API_KEY"), required: false, label: { pl: "Zapas dla kie.ai (Anthropic)", en: "Spare for kie.ai (Anthropic)" }, what: { pl: "Gdy kie.ai czegoś nie obsłuży (np. wyszukiwania w sieci) albo ma awarię, agent przełącza się na Anthropic.", en: "When kie.ai can't do something (e.g. web search) or is down, the agent switches to Anthropic." }, how: { pl: "ANTHROPIC_API_KEY obok KIE_API_KEY.", en: "ANTHROPIC_API_KEY next to KIE_API_KEY." } },
    { id: "secret", ok: has("NABLOKI_SECRET_KEY"), required: true, label: { pl: "Klucz szyfrowania", en: "Encryption key" }, what: { pl: "Bezpieczne przechowywanie haseł do skrzynek, sklepów i kurierów.", en: "Stores mailbox, shop and carrier passwords safely." }, how: { pl: "NABLOKI_SECRET_KEY: długi, losowy ciąg znaków.", en: "NABLOKI_SECRET_KEY: a long random string." } },
    { id: "db", ok: has("DATABASE_URL") || has("POSTGRES_URL"), required: true, label: { pl: "Baza danych", en: "Database" }, what: { pl: "Dane przetrwają restart serwera i działają na kilku serwerach naraz. Bez niej dane są w plikach.", en: "Data survives restarts and works across servers. Without it data lives in files." }, how: { pl: "DATABASE_URL (Postgres).", en: "DATABASE_URL (Postgres)." } },
    { id: "site", ok: has("NEXT_PUBLIC_SITE_URL"), required: true, label: { pl: "Adres strony", en: "Site address" }, what: { pl: "Poprawne linki w mailach: panel twórcy, linki śledzące, strona klienta.", en: "Correct links in emails: the creator hub, tracked links, the client page." }, how: { pl: "NEXT_PUBLIC_SITE_URL, np. https://app.nabloki.com", en: "NEXT_PUBLIC_SITE_URL, e.g. https://app.nabloki.com" } },
    { id: "mail", ok: mail, required: true, label: { pl: "Wysyłka maili", en: "Sending email" }, what: { pl: "Maile do twórców ze wspólnej domeny Nabloki (firmy mogą też podłączyć własne skrzynki).", en: "Emails to creators from Nabloki's shared domain (companies can also connect their own mailboxes)." }, how: { pl: "MANAGED_MAIL_DOMAIN i MANAGED_SMTP_* (albo SMTP_* dla jednej skrzynki).", en: "MANAGED_MAIL_DOMAIN and MANAGED_SMTP_* (or SMTP_* for one mailbox)." } },
    { id: "cron", ok: has("CRON_SECRET"), required: true, label: { pl: "Zegar agenta", en: "Agent timer" }, what: { pl: "Agent pracuje też, gdy nikt nie ma otwartej aplikacji.", en: "The agent keeps working when nobody has the app open." }, how: { pl: "CRON_SECRET i wywołanie /api/cron co kilka minut.", en: "CRON_SECRET and a call to /api/cron every few minutes." } },
    { id: "creators", ok: has("APIDIRECT_API_KEY") || has("YOUTUBE_API_KEY"), required: false, label: { pl: "Sprawdzone liczby twórców", en: "Verified creator numbers" }, what: { pl: "Prawdziwe zasięgi i zaangażowanie z Instagrama, TikToka i YouTube zamiast szacunków.", en: "Real reach and engagement from Instagram, TikTok and YouTube instead of estimates." }, how: { pl: "APIDIRECT_API_KEY (Instagram, TikTok) i YOUTUBE_API_KEY.", en: "APIDIRECT_API_KEY (Instagram, TikTok) and YOUTUBE_API_KEY." } },
    { id: "hearing", ok: has("DEEPGRAM_API_KEY"), required: false, label: { pl: "Słuch agenta w filmach", en: "The agent's hearing in videos" }, what: { pl: "Agent sprawdza też, co twórca mówi w filmie (oznaczenie reklamy, kod, obietnice). Bez tego ogląda tylko obraz i opis.", en: "The agent also checks what the creator says in a video (ad label, code, claims). Without it it checks only the picture and the caption." }, how: { pl: "DEEPGRAM_API_KEY (usługa zamiany mowy na tekst).", en: "DEEPGRAM_API_KEY (a speech-to-text service)." } },
    { id: "jev", ok: has("AI_GATEWAY_API_KEY") || has("TYPESAFE_API_KEY") || (has("VERCEL_OIDC_TOKEN") && has("NABLOKI_JEV")), required: false, label: { pl: "Druga kontrola (Jev)", en: "Second check (Jev)" }, what: { pl: "Tani model od prostych decyzji: sortuje odpowiedzi twórców i drugi raz czyta maile agenta. Najpierw tylko mierzy zgodność z Claude'em.", en: "A cheap model for simple decisions: sorts creators' replies and reads the agent's emails a second time. At first it only measures agreement with Claude." }, how: { pl: "Na Vercelu: NABLOKI_JEV=shadow. Gdzie indziej: AI_GATEWAY_API_KEY albo TYPESAFE_API_KEY. Potem NABLOKI_JEV=on, gdy zgodność jest wysoka.", en: "On Vercel: NABLOKI_JEV=shadow. Elsewhere: AI_GATEWAY_API_KEY or TYPESAFE_API_KEY. Then NABLOKI_JEV=on once agreement is high." } },
    { id: "push", ok: has("VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY"), required: false, label: { pl: "Decyzje na telefonie", en: "Decisions on the phone" }, what: { pl: "Powiadomienia z przyciskami „Zatwierdź” i „Nie wysyłaj” prosto na telefon.", en: "Notifications with “Approve” and “Don’t send” buttons straight to the phone." }, how: { pl: "VAPID_PUBLIC_KEY i VAPID_PRIVATE_KEY (wygeneruj: npx web-push generate-vapid-keys), opcjonalnie VAPID_SUBJECT (mailto:…).", en: "VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY (generate: npx web-push generate-vapid-keys), optionally VAPID_SUBJECT (mailto:…)." } },
    { id: "backup", ok: has("BACKUP_S3_ENDPOINT", "BACKUP_S3_BUCKET", "BACKUP_S3_ACCESS_KEY", "BACKUP_S3_SECRET_KEY"), required: false, label: { pl: "Codzienne kopie danych", en: "Daily backups" }, what: { pl: "Raz dziennie zaszyfrowana kopia wszystkich danych na Twoim dysku w chmurze. Bez tego zostaje kopia bazy u dostawcy i ręczne pobranie z panelu.", en: "Once a day an encrypted copy of all data in your cloud storage. Without it: the database provider's backups and the manual download in this panel." }, how: { pl: "BACKUP_S3_ENDPOINT, BACKUP_S3_BUCKET, BACKUP_S3_ACCESS_KEY, BACKUP_S3_SECRET_KEY (np. Cloudflare R2, AWS S3, Backblaze B2), opcjonalnie BACKUP_S3_REGION.", en: "BACKUP_S3_ENDPOINT, BACKUP_S3_BUCKET, BACKUP_S3_ACCESS_KEY, BACKUP_S3_SECRET_KEY (e.g. Cloudflare R2, AWS S3, Backblaze B2), optionally BACKUP_S3_REGION." } },
    { id: "billing", ok: has("STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"), required: false, label: { pl: "Płatności za Nabloki", en: "Payments for Nabloki" }, what: { pl: "Plany i okres próbny. Na pilotaż niepotrzebne.", en: "Plans and the trial. Not needed for a pilot." }, how: { pl: "STRIPE_SECRET_KEY i STRIPE_WEBHOOK_SECRET.", en: "STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET." } },
    { id: "errors", ok: has("ERROR_WEBHOOK_URL"), required: false, label: { pl: "Powiadomienia o błędach", en: "Error alerts" }, what: { pl: "Gdy coś przestanie działać, dostaniesz wiadomość (np. na Slacku).", en: "When something breaks you get a message (e.g. in Slack)." }, how: { pl: "ERROR_WEBHOOK_URL.", en: "ERROR_WEBHOOK_URL." } },
    { id: "budget", ok: has("NABLOKI_AI_BUDGET_USD"), required: false, label: { pl: "Limit kosztów AI", en: "AI cost limit" }, what: { pl: "Domyślny miesięczny limit na firmę (można zmienić dla każdej firmy).", en: "The default monthly limit per company (can be changed per company)." }, how: { pl: "NABLOKI_AI_BUDGET_USD, np. 50.", en: "NABLOKI_AI_BUDGET_USD, e.g. 50." } },
  ];
}

export type PilotNumbers = {
  creatorsContacted: number;
  replied: number;
  agreed: number;
  published: number;
  decisionsLast7d: number;
  /** A rough figure: decisions made in the last 7 days × their usual time, per day. */
  minutesPerDay: number;
  waitingNow: number;
};

const DAY = 86_400_000;

/** How a company's campaigns went: from the stored conversations and the person's clicks. */
export function pilotNumbers(runs: Run[], now = Date.now()): PilotNumbers {
  const deals = runs.flatMap((r) => r.outreach?.deals ?? []);
  const events = runs.flatMap((r) => r.outreach?.events ?? []);
  const decided = events.filter((e) => e.kind === "person_action" && e.by && now - Date.parse(e.at) <= 7 * DAY).length;
  const waiting = runs.flatMap((r) => decisionsFor(r, { locale: r.locale }));
  const perDecision = waiting.length ? estimateMinutes(waiting) / waiting.length : 1;
  return {
    creatorsContacted: deals.filter((d) => d.messages.some((m) => m.direction === "out" && m.status === "sent")).length,
    replied: deals.filter((d) => d.messages.some((m) => m.direction === "in")).length,
    agreed: deals.filter((d) => d.status === "agreed" || d.production).length,
    published: deals.filter((d) => d.production?.stage === "published").length,
    decisionsLast7d: decided,
    minutesPerDay: Math.round(((decided * perDecision) / 7) * 10) / 10,
    waitingNow: waiting.length,
  };
}

export type ProblemReport = { id: string; workspaceId: string | null; runId: string; dealId: string | null; decisionKey: string; title: string; note: string; by: string; at: string; excerpt: string };

/** "Report a problem" on a decision card: what the agent got wrong, with what the card showed. */
export async function reportProblem(input: Omit<ProblemReport, "id" | "at">) {
  const report: ProblemReport = { ...input, id: crypto.randomUUID().slice(0, 12), at: new Date().toISOString() };
  await kvSet("problemReports", report.id, report);
  return report;
}

export const listProblems = async (workspaceId?: string) =>
  (await kvList<ProblemReport>("problemReports")).filter((p) => !workspaceId || p.workspaceId === workspaceId).sort((a, b) => b.at.localeCompare(a.at));
