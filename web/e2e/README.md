# Testy w przeglądarce

Automat otwiera prawdziwą przeglądarkę i przechodzi przez stronę i aplikację tak jak człowiek:
klika, wypełnia formularze, sprawdza komunikaty. Działa bez kluczy AI (tryb demo).

## Co jest sprawdzane

| Zestaw | Co robi | Czas |
|---|---|---|
| `public` | Strona PL/EN na komputerze i telefonie, linki, dostępność, formularz „Umów rozmowę”, język z przeglądarki, logowanie, 404 | ok. 2 min |
| `agency` | Agencja od rejestracji do wyników: klient, kampania, czat, decyzje, odpowiedzi twórców, raport, menu i Ustawienia; potem klika każdy przycisk na każdym ekranie | ok. 10 min |
| `accounts` | Rejestracja marki z potwierdzeniem maila, reset hasła, zespół i uprawnienia, usuwanie osoby z zespołu, złośliwe dane, potrójne kliknięcia, brak internetu, wygasła sesja | ok. 4 min |
| `smoke-prod` | Krótka kontrola działającej strony po wdrożeniu. Tylko odczyt, bez logowania | kilka sekund |

## Jak uruchomić

Potrzebne: baza Postgres, Playwright z przeglądarką Chromium i zbudowana aplikacja.

```bash
npm run build
```

```bash
npm run e2e
```

Pojedynczy zestaw:

```bash
npm run e2e:agency
```

Kontrola produkcji:

```bash
npm run e2e:prod
```

Każdy zestaw startuje na świeżej, pustej bazie `nabloki_e2e`, więc niczego nie psuje w innych danych.
Wynik `PASS` oznacza, że wszystkie sprawdzenia przeszły; przy `FAIL` polecenie kończy się błędem.
Zrzuty ekranu i złapane maile są w `e2e/.out/`.

## Ustawienia

| Zmienna | Domyślnie | Do czego |
|---|---|---|
| `E2E_PG_ADMIN_URL` | `postgres://postgres@127.0.0.1:5433/postgres` | Połączenie, które może tworzyć bazy |
| `E2E_PORT` | `3400` | Port aplikacji na czas testu |
| `E2E_MAIL_PORT` | `2525` | Port, na którym test łapie maile |
| `E2E_PROD_URL` | `https://nabloki-agent.vercel.app` | Adres dla `e2e:prod` |

## Automat na GitHubie

- `.github/workflows/checks.yml`: przy każdym zapisie do `main` uruchamia lint, typy, testy kodu,
  budowanie i wszystkie trzy zestawy. Przy błędzie zapis jest oznaczony na czerwono, a zrzuty
  ekranu są do pobrania w wyniku.
- `.github/workflows/smoke.yml`: po każdym udanym wdrożeniu na Vercelu uruchamia kontrolę produkcji.

To kontrola obok wdrożenia, nie blokada: Vercel wdraża niezależnie od wyniku.

Sprawdzanie typów (`npx tsc --noEmit`) bez wcześniejszego budowania wymaga najpierw
`npx next typegen`, bo typy stron generuje Next.

## Gdy dodajesz nową funkcję

Dopisz sprawdzenie do pasującego zestawu. Sprawdzaj to, co widzi człowiek: czy element jest na
ekranie i da się go kliknąć, a nie tylko czy istnieje w kodzie strony.
