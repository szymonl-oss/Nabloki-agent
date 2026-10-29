# Nabloki: strona + Strateg kampanii

Next.js 16 (App Router), Tailwind CSS 4, Motion, next-intl (PL/EN) i `@anthropic-ai/sdk`.

- `/pl`, `/en`: strona produktu (wklejenie linku w hero od razu uruchamia agenta)
- `/pl/app`: start: link do strony marki + opcjonalny brief
- `/pl/app/<id>`: pokój kampanii: dziennik agenta, „tak rozumiem Twoją markę”, kampanie, twórcy, 👍/👎, pytania i kolejne rundy
- `/pl/app/<id>/outreach`: Negocjator: ramy, okno weta, „Do Twojej decyzji”, rozmowy z twórcami, wyłącznik

## Uruchomienie (Windows PowerShell)

Każdą komendę wpisz osobno:

```
npm install
```

```
npm run dev
```

Otwórz `http://localhost:3000`. **Bez klucza API aplikacja działa w trybie demo** (fikcyjna marka i twórcy), żeby dało się przeklikać cały proces.

## Prawdziwy agent

1. Skopiuj `.env.example` jako `.env.local` (`Copy-Item .env.example .env.local`).
2. Wpisz `ANTHROPIC_API_KEY` (klucz z console.anthropic.com).
3. Opcjonalnie `YOUTUBE_API_KEY` (YouTube Data API v3 w Google Cloud): wtedy liczby z YouTube są weryfikowane, a kanały, których API nie zna, odpadają.
4. Zrestartuj `npm run dev`.

## Negocjator (etap 2)

W pokoju kampanii oznacz 👍 twórców i kliknij „Przekaż do Negocjatora”. Ustal ramy (oferta, maksymalne stawki, limit maili, okno weta, ile agent może sam) i uruchom. Agent:

1. szuka publicznego e-maila twórcy (tylko opublikowanego, ze źródłem; bez zgadywania). Bez e-maila przygotowuje wiadomość do wysłania ręcznie (DM),
2. pisze pierwszy mail z nawiązaniem do posta, ze stopką RODO i opcją „STOP”,
3. wysyła po oknie weta albo po Twojej akceptacji, pilnując dziennego limitu,
4. czyta odpowiedzi (IMAP), odpowiada, negocjuje w widełkach, a stawki powyżej limitu i nietypowe warunki eskaluje do Ciebie z rekomendacją,
5. robi 2 follow-upy, szanuje wypis i zamyka rozmowy bez odpowiedzi.

W trybie demo twórcy odpowiadają automatycznie, a doba trwa ok. 20 sekund.

**Prawdziwa skrzynka:** w `.env.local` ustaw `SMTP_HOST`, `SMTP_USER` i `SMTP_PASS`. Dla Gmaila to `smtp.gmail.com` i hasło aplikacji (Konto Google → Bezpieczeństwo → Hasła aplikacji). Najlepiej użyć osobnego adresu, np. `collabs@twojamarka.pl`, z ustawionymi SPF/DKIM/DMARC.

**Praca w tle:** `npm run start` (lub `npm run dev`) uruchamia Negocjatora co 15 s także wtedy, gdy strona jest zamknięta. Na hostingu serverless (Vercel) ustaw `CRON_SECRET` i wywołuj co minutę `GET /api/outreach/cron` z nagłówkiem `Authorization: Bearer <CRON_SECRET>`.

## Koszty

Jedna pełna analiza (marka + 4 kampanie + twórcy) trwa zwykle kilka minut i korzysta z web search Claude'a. Koszt zależy od długości researchu, więc przy publicznym udostępnieniu ustaw `APP_ACCESS_CODE` i `RUNS_PER_DAY`.

## Testy

```
npm test
```

```
npm run lint
```

## Gdzie co jest

| Ścieżka | Co tam jest |
|---|---|
| `lib/agent/` | Silnik agenta: schematy, kroki Claude'a, weryfikacja twórców, rundy, tryb demo (opis w `../PLAN.md`) |
| `lib/store.ts`, `lib/db.ts` | Zapis runów i waitlisty: Postgres albo `.data/` |
| `app/api/runs/` | API agenta |
| `lib/outreach/` | Negocjator: reguły (limity, autonomia, RODO, wypisy), pętla, skrzynka SMTP/IMAP, prompty |
| `components/outreach/` | Interfejs Negocjatora |
| `components/app/` | Pokój kampanii |
| `components/sections/` | Sekcje strony produktu |
| `messages/pl.json`, `messages/en.json` | Całe copy strony i aplikacji |
| `lib/pricing.ts` | Ceny planów (placeholdery, `TODO`) |

## Przed startem publicznym

- Prawdziwe ceny w `lib/pricing.ts`, polityka prywatności i kontakt w stopce (`TODO`).
- Produkcja: `DATABASE_URL` (np. Neon/Supabase), `NEXT_PUBLIC_SITE_URL`, `APP_ACCESS_CODE`. Na Vercelu długie analizy wymagają planu z `maxDuration` 300 s.
