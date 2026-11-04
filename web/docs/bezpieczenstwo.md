# Bezpieczeństwo Nabloki: co jest zrobione i co jeszcze warto zrobić

## Sprawdzone w przeglądzie (listopad 2026)
- **Każdy adres w programie (API) sprawdza, kto pyta:**
  - zalogowaną osobę z tej firmy,
  - administratora platformy,
  - albo podpisany link lub klucz: link dla klienta, panel twórcy, Slack, powiadomienie na telefon, zegar agenta, poczta przychodząca, zapisy od twórców.
  - Wyjątki są celowe: logowanie, rejestracja i lista oczekujących, wszystkie z limitem prób.
- **Logowanie:**
  - hasła tylko jako skrót,
  - ciasteczko sesji niedostępne dla skryptów (HttpOnly, SameSite=Lax, Secure na https),
  - limity prób.
- **Klucze i hasła do skrzynek, sklepów i kurierów:**
  - zaszyfrowane kluczem `NABLOKI_SECRET_KEY`,
  - nigdy nie trafiają do logów ani do panelu.
- **Linki dla klientów i twórców:** losowe i wygasają. W bazie jest tylko ich skrót.
- **Przyciski w powiadomieniach na telefonie:** każdy działa tylko dla jednej sprawy i jednej osoby z firmy, przez 2 dni i tylko wtedy, gdy sprawa wciąż czeka.
- **Pobieranie filmów od twórców:**
  - tylko https i tylko adresy publiczne, sprawdzane także przy samym połączeniu i po każdym przekierowaniu,
  - limit 200 MB i 90 sekund,
  - pliki usuwane zaraz po sprawdzeniu.
- **Nagłówki bezpieczeństwa:**
  - zakaz osadzania strony w ramkach,
  - zakaz wtyczek i obcych formularzy,
  - HSTS,
  - nosniff,
  - izolacja okien.
- **Zależności:** `npm audit` nie zgłasza znanych podatności w paczkach produkcyjnych.
- **Treści od twórców i ze stron** są dla agenta danymi, nigdy poleceniami. Agent nie wyśle niczego ponad ustawione ramy bez kliknięcia człowieka.

## Poprawione w tym przeglądzie
- Limit zapisów na listę oczekujących (wcześniej go nie było).
- Pobieranie filmów sprawdza adres także przy samym połączeniu, więc podmiana adresu w trakcie nic nie da.
- Nowe nagłówki: zakaz osadzania, wtyczek i obcych formularzy oraz izolacja okien.

## Kopie danych
- Raz dziennie zaszyfrowana kopia wszystkich danych na Twoim dysku w chmurze, jeśli ustawisz `BACKUP_S3_*` (np. Cloudflare R2, AWS S3, Backblaze B2).
- W panelu właściciela, w sekcji „Zdrowie systemu”, widać datę ostatniej kopii i jest przycisk „Pobierz kopię teraz”.
- Kopię otwiera tylko ten sam `NABLOKI_SECRET_KEY`. Trzymaj go też w bezpiecznym miejscu poza serwerem, bo bez niego kopia jest bezużyteczna.
- Odtworzenie do pustej bazy:
  ```bash
  npx tsx scripts/restore-backup.ts plik.nbk --confirm
  ```
- Usuwanie starszych kopii ustaw w samym dysku w chmurze, w regułach usuwania plików, np. po 30 dniach.

## Warto jeszcze zrobić przed dużą skalą
1. **Zewnętrzny test penetracyjny:** firma, która spróbuje się włamać i opisze wyniki.
2. **Polityka CSP dla skryptów** (nonce). Dziś ograniczamy ramki, wtyczki i formularze, ale nie źródła skryptów.
3. **Logowanie dwuetapowe** dla właścicieli kont i administratora platformy.
4. **Rejestr działań administratora:** kto, kiedy i co zmienił w panelu.
5. **Plan na wypadek wycieku:** kto decyduje, kogo i w jakim czasie powiadamiamy (RODO: 72 godziny).
