# Konfiguracja logowania Google i Dysku Google

## Aktywny mechanizm logowania

Widoki Dysku i eksportu używają Firebase Authentication: GoogleAuthProvider oraz signInWithPopup() w src/core/googleDriveAuth.ts. Token Google Drive jest pobierany z poświadczenia Firebase i przechowywany wyłącznie w pamięci bieżącej sesji.

To nie jest obecnie bezpośrednie logowanie Google Identity Services (GIS). W src/core/googleDrive.ts znajdują się pomocnicze funkcje GIS, ale widoki aplikacji ich nie wywołują. Nie należy konfigurować aktywnego logowania tak, jakby przycisk korzystał z initTokenClient().

Konfiguracja Firebase ma authDomain: kapi-kluska.firebaseapp.com. Ta domena obsługuje wewnętrzny popup/handler OAuth. Aplikacja nie potrzebuje własnego endpointu callback pod domeną Cloud Run.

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

## 1. Włącz Google Drive API i dostawcę Google

1. Otwórz Google Cloud Console i wybierz projekt powiązany z Firebase kapi-kluska.
2. W APIs & Services → Library włącz Google Drive API.
3. W Firebase Console → Authentication → Sign-in method upewnij się, że dostawca Google jest włączony.
4. Jeżeli ekran zgody OAuth jest w trybie testowym, dodaj konto Google jako test user.

## 2. Dodaj domeny środowisk do Firebase Authentication

Otwórz Firebase Console → Authentication → Settings → Authorized domains. Dodaj same hostnames — bez https://, ścieżki i końcowego ukośnika:

- ais-dev-r2nvu2df7g4qogyif4p6yg-616737350979.europe-west1.run.app
- ais-pre-r2nvu2df7g4qogyif4p6yg-616737350979.europe-west1.run.app
- piotrgozdziecki.github.io — jeżeli nadal używasz publicznej wersji GitHub Pages.
- localhost — wyłącznie do lokalnego developmentu, jeżeli logowanie lokalne jest potrzebne.

**Ważne:** dla aktualnego kodu Cloud Run hostnames dodaje się do listy Authorized domains w Firebase Authentication. Nie są one callback URI. Nie dodawaj ścieżek typu /auth/callback ani /__/auth/handler pod domenami run.app.

## 3. OAuth Web client i adres handlera Firebase

W zwykłej konfiguracji Firebase dostawca Google korzysta z konfiguracji OAuth przypiętej do projektu Firebase. Nie twórz drugiego klienta OAuth tylko dlatego, że uruchamiasz aplikację pod nowym adresem Cloud Run.

Jeśli musisz ręcznie odtworzyć własny klient OAuth typu Web application, oficjalna procedura Firebase wskazuje domeny Firebase jako Authorized JavaScript origins:

- https://kapi-kluska.firebaseapp.com
- https://kapi-kluska.web.app — jeżeli używasz tej domeny Firebase Hosting.

Dla ręcznie skonfigurowanego klienta OAuth zachowaj handler Firebase jako Authorized redirect URI:

- https://kapi-kluska.firebaseapp.com/__/auth/handler
- https://kapi-kluska.web.app/__/auth/handler — jeżeli używasz tej domeny Firebase Hosting.

To nie jest callback aplikacji Cloud Run. Popup korzysta z handlera skonfigurowanego w authDomain Firebase. Jeżeli Firebase automatycznie zarządza klientem OAuth, nie zmieniaj ręcznie tych danych bez potrzeby.

Źródła: Firebase — konfiguracja logowania Google: https://firebase.google.com/docs/auth/web/google-signin oraz Firebase — FAQ, ręczne tworzenie klienta OAuth i Authorized domains: https://firebase.google.com/docs/auth/faq-and-troubleshooting.

## 4. Zakres dostępu do Dysku

Aktywny przepływ Firebase prosi o zakres https://www.googleapis.com/auth/drive. To szeroki zakres, ale obecna funkcja przeglądania i importowania mediów wyszukuje pliki na całym Dysku użytkownika. Sam zakres drive.file ograniczyłby widoczność do plików utworzonych przez aplikację lub wybranych/otwartych przez nią; przejście na niego wymagałoby wdrożenia Google Picker i zmiany sposobu importu.

Kod nie potrzebuje dodatkowych zakresów drive.activity, drive.appdata, drive.apps.readonly, drive.install, drive.meet.readonly, drive.metadata, drive.photos.readonly, drive.readonly ani drive.scripts. Aktywna konfiguracja prosi więc tylko o pojedynczy zakres drive, który zachowuje obecne możliwości operacji na całym Dysku.

## 5. Sekrety i zmienne środowiskowe

- Nie umieszczaj OAuth client secret ani klucza GEMINI_API_KEY w kodzie przeglądarki, repozytorium lub zmiennych VITE_....
- Aktywne logowanie Firebase nie korzysta z VITE_GOOGLE_CLIENT_ID. Zmienna ta jest używana wyłącznie przez pomocnicze funkcje GIS, które nie są obecnie podłączone do widoków logowania.
- firebase-applet-config.json zawiera publiczną konfigurację klienta Firebase; nie jest miejscem na tajne klucze.
- APP_URL określa adres wdrożenia i może służyć do linków/API, ale nie jest adresem callback OAuth.

## 6. Test po konfiguracji

Na obu środowiskach Cloud Run wykonaj osobno:

1. Otwórz aplikację przez właściwy adres HTTPS.
2. Uruchom połączenie z Google i sprawdź, czy popup logowania się otwiera.
3. Sprawdź, czy po przyznaniu dostępu aplikacja pokazuje konto Google i listę projektów.
4. Zapisz mały projekt, odśwież listę, wczytaj go ponownie.
5. Przetestuj import jednego pliku multimedialnego i eksport wideo na Dysk.

Działający build nie potwierdza ustawień prywatnego projektu Firebase/Google Cloud ani prawidłowego działania konta OAuth. Te punkty trzeba zweryfikować w konsoli i na wdrożonych adresach.

## 7. Jak działa synchronizacja

- Zapis: Kapi-Studio tworzy własny folder projektu na Dysku, przesyła pliki źródłowe wideo/zdjęć/audio oraz plik manifestu projektu.
- Kolejny zapis: istniejące pliki tej kopii są aktualizowane, zamiast tworzyć nową kopię przy każdym kliknięciu.
- Wczytywanie: aplikacja pobiera manifest i pliki źródłowe, odtwarza lokalne uchwyty Blob i zastępuje nimi bieżący projekt w edytorze.
- Token: access token istnieje tylko w pamięci bieżącej sesji i nie jest zapisywany w localStorage ani w projekcie. Po odświeżeniu strony użytkownik musi ponownie połączyć konto.
- Offline: edycja lokalna i projekty zapisane w przeglądarce nadal działają bez połączenia. Synchronizacja z Google Drive wymaga internetu.