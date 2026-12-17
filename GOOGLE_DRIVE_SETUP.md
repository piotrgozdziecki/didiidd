# Konfiguracja logowania Google i Dysku Google

Integracja Kapi-Studio używa Google Identity Services w trybie tokenowym (popup) oraz ograniczonego zakresu
`drive.file`. Jest to wariant dla statycznego hostingu GitHub Pages: access token jest przechowywany
tylko w pamięci bieżącej sesji i odnawiany po ponownym kliknięciu połączenia. Aplikacja tworzy własne
foldery i pliki projektów; nie żąda ogólnego dostępu do całego Dysku.

> **Uwaga:** logowanie używane obecnie przez okno Dysku i eksport przechodzi przez Firebase Authentication
> (`src/core/googleDriveAuth.ts`). Poniższe kroki dotyczą bezpośredniego OAuth przez Google Identity Services;
> `VITE_GOOGLE_CLIENT_ID` nie naprawia sekretu klienta skonfigurowanego w Firebase.

## Błąd Firebase `auth/invalid-credential` / `invalid_client`

Komunikat `The provided client secret is invalid` oznacza nieprawidłowy sekret OAuth zapisany w konfiguracji
dostawcy Google w Firebase. To ustawienie serwerowe — nie należy dodawać Client Secret do kodu, pliku `.env`,
zmiennej `VITE_...` ani repozytorium.

1. W Firebase Console otwórz **Authentication → Sign-in method → Google**.
2. Sprawdź, czy Web Client ID i Client Secret pochodzą z tego samego klienta OAuth typu **Web application**
   w projekcie Google Cloud powiązanym z Firebase.
3. Jeśli sekret został zmieniony lub unieważniony, wygeneruj nowy sekret dla tego klienta i zaktualizuj
   konfigurację dostawcy Google w Firebase.
4. W Google Cloud Console dodaj do klienta OAuth autoryzowany URI przekierowania:
   `https://kapi-kluska.firebaseapp.com/__/auth/handler`.
5. Zapisz konfigurację i ponów logowanie.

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
5. Skopiuj **Client ID**. Nie umieszczaj client secret w frontendzie, repozytorium ani zmiennej `VITE_...`.

## 3. Identyfikator w aplikacji

Publiczny Client ID, który przekazałeś, jest skonfigurowany w `src/core/googleDrive.ts`. Client ID jest jawny z założenia i trafia do JavaScriptu przeglądarki. Repozytorium nie powinno zawierać client secret.

Jeżeli zmienisz projekt OAuth, zaktualizuj `GOOGLE_OAUTH_CLIENT_ID` w `src/core/googleDrive.ts` i wykonaj ponowne wdrożenie. Możesz też nadpisać go zmienną build-time `VITE_GOOGLE_CLIENT_ID`.

Przed pierwszym logowaniem Google Cloud musi mieć:
- włączone **Google Drive API** w projekcie powiązanym z tym Client ID;
- typ klienta OAuth **Web application**;
- autoryzowany origin dokładnie `https://piotrgozdziecki.github.io` (bez ścieżki `/didiidd`);
- konto dodane jako tester, jeżeli ekran zgody OAuth jest w trybie testowym;
- wymagane dane ekranu zgody, w tym nazwę aplikacji i kontakt.

Publiczne repozytorium nie pozwala odczytać ustawień prywatnego projektu Google Cloud, dlatego tych ustawień nie da się potwierdzić samym przeglądem kodu.

Do lokalnego developmentu wpisz ten sam Client ID do lokalnego pliku `.env.local` jako:

```dotenv
VITE_GOOGLE_CLIENT_ID=twój-client-id.apps.googleusercontent.com
```

Nie commituj pliku `.env.local`.

## 4. Jak działa synchronizacja

- **Zapis:** Kapi-Studio tworzy własny folder projektu na Dysku, przesyła pliki źródłowe wideo/zdjęć/audio oraz plik manifestu projektu.
- **Kolejny zapis:** istniejące pliki tej kopii są aktualizowane, zamiast tworzyć nową kopię przy każdym kliknięciu.
- **Wczytywanie:** aplikacja pobiera manifest i pliki źródłowe, odtwarza lokalne uchwyty Blob i zastępuje nimi bieżący projekt w edytorze.
- **Uprawnienia:** przed aktywacją Dysku aplikacja sprawdza, czy Google faktycznie przyznało zakres `drive.file`; token OAuth istnieje tylko w pamięci bieżącej sesji i nie jest zapisywany w localStorage ani w projekcie.
- **Model bezpieczeństwa:** Google rekomenduje Authorization Code + PKCE z backendem dla najwyższego poziomu bezpieczeństwa. Ten statyczny wariant używa wspieranego GIS Token Model, ponieważ GitHub Pages nie uruchamia serwera do wymiany kodu ani bezpiecznego przechowywania refresh tokenów. Do przejścia na Code Model potrzebny będzie osobny backend.
- **Offline:** edycja lokalna i projekty zapisane w przeglądarce nadal działają bez połączenia. Synchronizacja z Google Drive wymaga internetu.

Po poprawnym skonfigurowaniu Google Cloud można od razu testować logowanie na opublikowanej stronie. Po pierwszym połączeniu wykonaj test zapisu małego projektu, odśwież listę, wczytaj kopię i dopiero potem używaj synchronizacji dla dużych materiałów.
