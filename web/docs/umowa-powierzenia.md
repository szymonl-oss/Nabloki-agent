# Umowa powierzenia przetwarzania danych osobowych (szkic do weryfikacji przez prawnika)

> Wersja robocza. Nie jest poradą prawną. Uzupełnij miejsca w nawiasach kwadratowych i daj do sprawdzenia prawnikowi przed użyciem.

zawarta [data] pomiędzy:

**[Nazwa firmy klienta]**, [adres], NIP [numer], zwaną dalej **Administratorem**,
a
**[Nazwa spółki Nabloki]**, [adres], NIP [numer], zwaną dalej **Przetwarzającym**.

## §1. Przedmiot
1. Administrator powierza Przetwarzającemu przetwarzanie danych osobowych w zakresie potrzebnym do korzystania z usługi Nabloki: planowania kampanii, wyboru twórców, korespondencji, umów, wysyłek, sprawdzania treści, rozliczeń i wyników.
2. Przetwarzający przetwarza dane wyłącznie na udokumentowane polecenie Administratora. Poleceniem są także ustawienia i kliknięcia w aplikacji.

## §2. Rodzaj danych i kategorie osób
1. Osoby:
   - twórcy internetowi i ich agenci,
   - klienci Administratora i ich pracownicy,
   - użytkownicy kont Administratora.
2. Dane:
   - imię i nazwisko lub pseudonim,
   - publiczne profile i ich statystyki, w tym historia liczby obserwujących,
   - służbowy adres e-mail i korespondencja,
   - adres wysyłki, dane do umowy i rachunku (w tym numer konta i, jeśli dotyczy, numer podatkowy),
   - treści przesłane do akceptacji: teksty, obrazy, filmy oraz zapis mowy z filmów,
   - wyniki publikacji.
3. Przetwarzający nie przetwarza celowo szczególnych kategorii danych (art. 9 RODO).

## §3. Obowiązki Przetwarzającego
1. Przetwarzający:
   - zapewnia poufność: dostęp mają tylko upoważnione osoby, zobowiązane do zachowania tajemnicy,
   - stosuje środki bezpieczeństwa opisane w załączniku 1,
   - pomaga Administratorowi w realizacji praw osób (dostęp, usunięcie, eksport danych) i w obowiązkach z art. 32–36 RODO,
   - zgłasza Administratorowi naruszenie ochrony danych bez zbędnej zwłoki, nie później niż w ciągu [36] godzin od jego wykrycia,
   - po zakończeniu umowy usuwa dane albo je zwraca, według wyboru Administratora. Kopie zapasowe usuwa w ciągu [30] dni.
2. Przetwarzający udostępnia informacje potrzebne do wykazania zgodności i umożliwia audyt po uprzednim uzgodnieniu terminu, nie częściej niż raz w roku, chyba że doszło do naruszenia.

## §4. Dalsze powierzenie (podprzetwarzający)
1. Administrator zgadza się na korzystanie z podmiotów wymienionych w załączniku 2.
2. O zmianie podprzetwarzającego Przetwarzający informuje z wyprzedzeniem [14] dni. Administrator może zgłosić sprzeciw.
3. Przekazanie danych poza EOG odbywa się na podstawie standardowych klauzul umownych UE albo ram EU–US Data Privacy Framework.

## §5. Postanowienia końcowe
1. Umowa obowiązuje przez czas korzystania z usługi Nabloki.
2. W sprawach nieuregulowanych stosuje się RODO i prawo [polskie].

---

### Załącznik 1. Środki bezpieczeństwa
- Szyfrowanie połączeń (HTTPS).
- Szyfrowanie w spoczynku:
  - haseł i tokenów integracji (AES-256-GCM),
  - kopii zapasowych.
- Hasła użytkowników przechowywane wyłącznie jako skrót.
- Dostęp do danych firmy mają tylko osoby z jej konta. Panel administratora platformy nie pokazuje wartości kluczy.
- Pobieranie plików od twórców:
  - tylko z publicznych adresów https, z limitem rozmiaru i czasu,
  - pliki usuwane zaraz po sprawdzeniu.
- Linki dla klientów i twórców są losowe i wygasają. W bazie przechowujemy tylko ich skrót.
- Limity prób przy logowaniu, rejestracji i formularzach publicznych.
- Kopia zapasowa raz dziennie, zaszyfrowana, z możliwością odtworzenia.
- Rejestr błędów i powiadomienia o awariach.

### Załącznik 2. Podprzetwarzający
| Podmiot | Cel | Miejsce |
|---|---|---|
| [dostawca hostingu i bazy danych] | serwery i baza danych | [UE] |
| Anthropic PBC | model AI agenta (analiza, pisanie, sprawdzanie treści i klatek filmów) | USA |
| kie.ai (jeśli włączony) | pośrednik w dostępie do modelu AI agenta (te same zadania co Anthropic) | [do uzupełnienia] |
| API Direct | publiczne dane profili i postów z mediów społecznościowych | [do uzupełnienia] |
| Deepgram, Inc. | zamiana mowy z filmów na tekst (jeśli włączona) | USA |
| TypeSafe AI (bezpośrednio albo przez Vercel AI Gateway; jeśli włączony) | sortowanie odpowiedzi twórców i druga kontrola maili przed wysłaniem | USA |
| [dostawca przechowywania kopii] | zaszyfrowane kopie zapasowe | [UE] |
| [dostawca poczty] | wysyłka i odbiór maili do twórców | [do uzupełnienia] |
| Stripe | płatności za usługę (dane rozliczeniowe Administratora) | USA/UE |
| EasyPost (jeśli włączony) | etykiety i śledzenie przesyłek | USA |
