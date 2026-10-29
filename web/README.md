# Nabloki: strona produktu

Landing + waitlista dla Nabloki. Next.js 16 (App Router, Turbopack), Tailwind CSS 4, Motion (Framer Motion), next-intl (PL/EN).

## Uruchomienie

```bash
npm install
npm run dev        # http://localhost:3000 → przekierowanie na /pl albo /en wg Accept-Language
npm run build && npm run start
npm run lint
```

## Zmienne środowiskowe (wszystkie opcjonalne)

| Zmienna | Do czego |
|---|---|
| `NEXT_PUBLIC_SITE_URL` | Kanoniczny adres strony (hreflang, sitemap, OG). Domyślnie `http://localhost:3000` |
| `DATABASE_URL` | Postgres dla waitlisty (tabela `waitlist` tworzy się sama). Bez niej zapisy trafiają do `.data/waitlist.json` (tylko dev) |
| `SLACK_WEBHOOK_URL` | Powiadomienie na Slacka o każdym nowym zapisie |

## Gdzie co jest

- `messages/pl.json`, `messages/en.json`: **całe copy strony**. Komponenty nie zawierają tekstu.
- `lib/pricing.ts`: ceny planów (placeholdery wczesnego dostępu, oznaczone `TODO`).
- `app/globals.css`: tokeny designu (kolory, gradient akcentu, promienie, typografia `.display`).
- `components/sections/*`: sekcje strony w kolejności z `app/[locale]/page.tsx`.
- `app/api/waitlist/route.ts` + `lib/waitlist.ts`: zapis na waitlistę (walidacja zod, honeypot, Postgres albo plik).
- `proxy.ts`: wykrywanie języka (w Next 16 `middleware` nazywa się `proxy`).

## Przed startem publicznym

- Prawdziwe ceny w `lib/pricing.ts`.
- Strona polityki prywatności i adres kontaktowy w `components/sections/Footer.tsx` (`TODO`).
- `NEXT_PUBLIC_SITE_URL` i `DATABASE_URL` na produkcji (np. Vercel + Neon/Supabase).
