# Testing sign-in and sync locally

The Firebase emulators stand in for the cloud, so no real account is created.

1. `npm run build && npx vite preview --port 4173` and, in another terminal, `npm run emulators` (needs Java 11+).
2. Open `http://localhost:4173/signin/?emu=1&mode=create` and create a test account, for example
   name `Test Fitter`, email `fitter.demo@example.com`, password `workshop2026`.
3. Verify it: the emulator lists the link at `http://127.0.0.1:9099/emulator/v1/projects/machinemitra/oobCodes`;
   open it, then press **I have verified** in the app's Settings. The sync chip turns to **Synced**.
4. Add the sample machine, then delete the browser's `mm-<uid>` IndexedDB database and reload: the machine, its
   learned sound, checks and tickets come back from the emulator, and a new check uses the downloaded model.
5. `npm run test:rules` runs the Firestore rules cases (docs/results_rules.md).

`?emu=0` switches the browser back to the real project.
