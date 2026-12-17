import { FirebaseError, initializeApp, getApp, getApps } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

// The editor currently supports browsing/importing media from the user's Drive,
// so the broad Drive scope is required. One scope is sufficient; the additional
// activity, appdata, metadata and read-only scopes were redundant.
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

let isSigningIn = false;
// Access tokens are kept strictly in memory and cleared on sign-out or 401.
let cachedAccessToken: string | null = null;

export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthFailure?.();
      }
    } else {
      cachedAccessToken = null;
      onAuthFailure?.();
    }
  });
};

export const googleSignIn = async (): Promise<{ user: User; accessToken: string }> => {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Nie udało się uzyskać tokenu dostępu do Dysku Google.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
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
    throw error;
  } finally {
    isSigningIn = false;
  }
};

export const getAccessToken = async (): Promise<string | null> => {
  return cachedAccessToken;
};

export const invalidateAccessToken = (): void => {
  cachedAccessToken = null;
};

export const logout = async (): Promise<void> => {
  cachedAccessToken = null;
  await auth.signOut();
};
