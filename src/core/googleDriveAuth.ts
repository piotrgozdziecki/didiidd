import { FirebaseError, initializeApp, getApp, getApps } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

// The full Drive scope is intentional: the media browser searches existing
// files throughout the user's Drive, not only files created by this app.
export const SCOPES = [
  'https://www.googleapis.com/auth/drive'
] as const;

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
for (const scope of SCOPES) {
  provider.addScope(scope);
}
provider.setCustomParameters({
  prompt: 'select_account'
});

type AuthObserver = {
  onAuthSuccess?: (user: User, token: string) => void;
  onAuthFailure?: () => void;
};

const authObservers = new Set<AuthObserver>();
let authListenerStarted = false;
let authStateReady = false;
let currentUser: User | null = null;
let isSigningIn = false;

// Google access tokens are short-lived. Keep them in memory only; never persist
// them in localStorage, IndexedDB, project files or the URL.
let cachedAccessToken: string | null = null;

function notifyObserver(observer: AuthObserver): void {
  if (!authStateReady) return;

  // Firebase may notify us about the signed-in user before the popup promise
  // returns its Google access token. Wait for googleSignIn() to publish it.
  if (isSigningIn && currentUser && !cachedAccessToken) return;

  if (currentUser && cachedAccessToken) {
    observer.onAuthSuccess?.(currentUser, cachedAccessToken);
  } else {
    observer.onAuthFailure?.();
  }
}

function notifyAuthObservers(): void {
  for (const observer of authObservers) {
    notifyObserver(observer);
  }
}

function startAuthListener(): void {
  if (authListenerStarted) return;
  authListenerStarted = true;

  onAuthStateChanged(auth, (user: User | null) => {
    currentUser = user;
    authStateReady = true;

    if (!user) {
      cachedAccessToken = null;
    }

    notifyAuthObservers();
  });
}

export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  const observer: AuthObserver = { onAuthSuccess, onAuthFailure };
  authObservers.add(observer);
  startAuthListener();
  notifyObserver(observer);

  // The Firebase listener is shared by the whole app. Unsubscribing a view
  // removes only that view's observer, so a login in another view is reflected
  // everywhere without opening a second popup.
  return () => {
    authObservers.delete(observer);
  };
};

export const googleSignIn = async (): Promise<{ user: User; accessToken: string }> => {
  try {
    isSigningIn = true;
    cachedAccessToken = null;
    notifyAuthObservers();

    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Google nie zwróciło tokenu dostępu do Dysku. Zamknij okno i spróbuj połączyć konto ponownie.');
    }

    currentUser = result.user;
    cachedAccessToken = credential.accessToken;
    authStateReady = true;
    notifyAuthObservers();

    return { user: result.user, accessToken: credential.accessToken };
  } catch (error) {
    if (error instanceof FirebaseError && error.code === 'auth/unauthorized-domain') {
      const hostname =
        typeof window !== 'undefined' ? window.location.hostname : 'tej domenie';
      throw new Error(
        `Domena "${hostname}" nie jest dodana do autoryzowanych domen Firebase. W Firebase Console otwórz Authentication → Settings → Authorized domains i dodaj ${hostname}.`
      );
    }
    if (error instanceof FirebaseError && error.code === 'auth/invalid-credential') {
      throw new Error(
        'Nieprawidłowa konfiguracja logowania Google w Firebase. Administrator musi sprawdzić Client ID i Client Secret dostawcy Google w Firebase Authentication.'
      );
    }
    if (error instanceof FirebaseError && error.code === 'auth/operation-not-allowed') {
      throw new Error('Logowanie Google nie jest włączone w Firebase Authentication → Sign-in method.');
    }
    if (error instanceof FirebaseError && error.code === 'auth/popup-blocked') {
      throw new Error('Przeglądarka zablokowała okno logowania Google. Zezwól tej stronie na wyskakujące okna i spróbuj ponownie.');
    }
    if (error instanceof FirebaseError && error.code === 'auth/popup-closed-by-user') {
      throw new Error('Okno logowania Google zostało zamknięte przed zakończeniem autoryzacji.');
    }
    if (error instanceof FirebaseError && error.code === 'auth/network-request-failed') {
      throw new Error('Nie udało się połączyć z usługą logowania Google. Sprawdź internet i spróbuj ponownie.');
    }
    throw error;
  } finally {
    isSigningIn = false;
    notifyAuthObservers();
  }
};

export const getAccessToken = async (): Promise<string | null> => {
  return cachedAccessToken;
};

export const invalidateAccessToken = (): void => {
  cachedAccessToken = null;
  notifyAuthObservers();
};

export const logout = async (): Promise<void> => {
  cachedAccessToken = null;
  currentUser = null;
  authStateReady = true;
  notifyAuthObservers();
  await auth.signOut();
};
