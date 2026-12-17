# Konfiguracja logowania Google i Dysku Google

Integracja Kapi-Studio używa Google Identity Services w modelu OAuth popup oraz zakresu
`drive.file`. Aplikacja tworzy własne foldery projektów i zarządza plikami, które sama
utworzyła. Nie otrzymuje ogólnego dostępu do całego Dysku.

## 1. Włącz Google Drive API

1. Otwórz [Google Cloud Console](https://console.cloud.google.com/).
2. Utwórz projekt lub wybierz istniejący.
3. W sekcji **APIs & Services → Library** włącz **Google Drive API**.
4. Skonfiguruj ekran zgody OAuth. Podczas testów w trybie External dodaj konto Google jako test user.

## 2. Utwórz identyfikator OAuth

1. Przejdź do **APIs & Services → Credentials → Create credentials → OAuth client ID**.
2. Wybierz typ **Web application**.
3. W polu **Authorized JavaScript origins** dodaj:
   - `https://piotrgozdziecki.github.io`
   - `http://localhost:5173` (tylko do lokalnego developmentu)
4. W tym modelu używany jest popup token flow, dlatego nie trzeba dodawać redirect URI.
5. Skopiuj **Client ID**. Nie twórz ani nie umieszczaj w aplikacji client secret.

## 3. Identyfikator w aplikacji

Publiczny Client ID jest skonfigurowany w kodzie Kapi-Studio jako identyfikator przeglądarkowy. Jest to normalne: Client ID trafia do publicznego JavaScriptu. Nie umieszczaj w kodzie tajnego klucza klienta.

Jeżeli w przyszłości zmienisz projekt OAuth, zaktualizuj `GOOGLE_OAUTH_CLIENT_ID` w `src/core/googleDrive.ts` i wykonaj ponowne wdrożenie. Alternatywnie możesz nadpisać go zmienną build-time `VITE_GOOGLE_CLIENT_ID`.

Przed pierwszym logowaniem sprawdź, czy w Google Cloud jest włączone Drive API, czy konto jest uprawnionym testerem (gdy ekran zgody pozostaje w trybie testowym) i czy lista **Authorized JavaScript origins** zawiera `https://piotrgozdziecki.github.io`.

Do lokalnego developmentu wpisz ten sam Client ID do lokalnego pliku `.env.local` jako:

```dotenv
VITE_GOOGLE_CLIENT_ID=twój-client-id.apps.googleusercontent.com
```

Nie commituj pliku `.env.local`.

## 4. Jak działa synchronizacja

- **Zapis:** Kapi-Studio tworzy własny folder projektu na Dysku, przesyła pliki źródłowe wideo/zdjęć/audio oraz plik manifestu projektu.
- **Kolejny zapis:** istniejące pliki tej kopii są aktualizowane, zamiast tworzyć nową kopię przy każdym kliknięciu.
- **Wczytywanie:** aplikacja pobiera manifest i pliki źródłowe, odtwarza lokalne uchwyty Blob i zastępuje nimi bieżący projekt w edytorze.
- **Uprawnienia:** używany jest ograniczony zakres `drive.file`; token OAuth istnieje tylko w pamięci bieżącej sesji i nie jest zapisywany w localStorage ani w projekcie.
- **Offline:** edycja lokalna i projekty zapisane w przeglądarce nadal działają bez połączenia. Synchronizacja z Google Drive wymaga internetu.

Pierwsze logowanie oraz dostęp do plików będą możliwe dopiero po skonfigurowaniu Client ID i ponownym wdrożeniu aplikacji.
