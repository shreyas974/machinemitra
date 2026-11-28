// Public configuration. A Firebase web config is an identifier, not a secret: what anyone can read or write is
// decided by Firebase Auth and the Firestore rules (firebase/firestore.rules), and the key only works from the
// domains listed in the project's authorized domains.

export const PRODUCTION_HOST = 'machinemitra.vercel.app';

// On our own domain Firebase's sign-in helper pages are served through it (vercel.json rewrites /__/auth), so the
// Google sign-in popup stays first-party in browsers that block third-party storage.
const authDomain = typeof location !== 'undefined' && location.hostname === PRODUCTION_HOST ? PRODUCTION_HOST : 'machinemitra.firebaseapp.com';

export const firebaseConfig = {
  apiKey: 'AIzaSyCOERMZQ4XpGL14iVvq6UfqZGxzsrBDZcg',
  authDomain,
  projectId: 'machinemitra',
  storageBucket: 'machinemitra.firebasestorage.app',
  messagingSenderId: '455784162320',
  appId: '1:455784162320:web:997f02623d75c014325695',
};

export const REPO_URL = 'https://github.com/shreyas974/machinemitra';
