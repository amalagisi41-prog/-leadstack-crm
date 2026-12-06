# Firebase setup

## Production project

The production Firebase project is `artisan-leadstack`. Select that project in the Firebase Console and use it for the production deployment. Older setup notes referred to `artisan-agentstack`; do not use that name for the current production project.

The repository keeps the source of truth for Firebase configuration in:

- `firebase.json`
- `firestore.rules`
- `firestore.indexes.json`
- `storage.rules`

If this checkout has no local `.firebaserc`, create one with:

```json
{
  "projects": {
    "default": "artisan-leadstack"
  }
}
```

Do not commit service-account credentials, private keys, or `.env.local`.

## Local server credentials

If a local server-side feature needs Firebase Admin access, create or select a service account for `artisan-leadstack` in Firebase Console → Project settings → Service accounts. Keep its JSON file outside the repository and copy only the required values into the gitignored `.env.local`:

```env
FIREBASE_ADMIN_PROJECT_ID=artisan-leadstack
FIREBASE_ADMIN_CLIENT_EMAIL=
FIREBASE_ADMIN_PRIVATE_KEY=
```

Store production values in the deployment platform’s sensitive environment-variable settings. Never print, commit, or paste a private key into chat.

## Deploying production rules and indexes

Authenticate with an account that has deployment access to `artisan-leadstack`. If Firebase CLI reports expired credentials, run `firebase login --reauth`. Then deploy the checked-in rules and indexes:

```sh
firebase deploy --only firestore:rules,firestore:indexes,storage --project artisan-leadstack
```

Use the deployment output as the release receipt. The Firestore and Storage rules in this repository are the security source of truth; do not replace them with broad examples such as “allow writes for any signed-in user.” Firestore client writes for server-managed records are intentionally denied, and Storage writes are limited by workspace role, path, size, and content type.

Find the active Storage bucket in the Firebase Console for `artisan-leadstack`; do not infer its name from an older project or setup note.
