# Nabloki: strona + Strateg kampanii

Next.js 16 (App Router), Tailwind CSS 4, Motion, next-intl (PL/EN) i `@anthropic-ai/sdk`.

- `/pl`, `/en`: strona produktu (wklejenie linku w hero od razu uruchamia agenta)
- `/pl/app`: start: link do strony marki + opcjonalny brief
- `/pl/app/<id>`: pokój kampanii: dziennik agenta, „tak rozumiem Twoją markę”, kampanie, twórcy, 👍/👎, pytania i kolejne rundy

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
| `components/app/` | Pokój kampanii |
| `components/sections/` | Sekcje strony produktu |
| `messages/pl.json`, `messages/en.json` | Całe copy strony i aplikacji |
| `lib/pricing.ts` | Ceny planów (placeholdery, `TODO`) |

## Przed startem publicznym

- Prawdziwe ceny w `lib/pricing.ts`, polityka prywatności i kontakt w stopce (`TODO`).
- Produkcja: `DATABASE_URL` (np. Neon/Supabase), `NEXT_PUBLIC_SITE_URL`, `APP_ACCESS_CODE`. Na Vercelu długie analizy wymagają planu z `maxDuration` 300 s.
