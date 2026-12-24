# Cadence Firestore Security Specification

## 1. Data Invariants
1. **Strict Single-Tenant Ownership (Master Gate)**: Every document lives under `/users/{userId}` (or one of its subcollections). Only the authenticated user with `request.auth.uid == userId` and `request.auth.token.email_verified == true` may create, update, or delete data, and only `request.auth.uid == userId` may read or list documents.
2. **PII Isolation**: `email` and `displayName` reside strictly in `/users/{userId}` and are unreadable by any other user (`allow list: if false;` on `/users`).
3. **Immutable Identity & Timestamps**: `ownerId` must equal `request.auth.uid` on create and cannot change on update. `createdAt` must equal `request.time` on create and cannot change on update. `updatedAt` must equal `request.time` on every create and update.
4. **No Shadow Fields**: Every `create` verifies `keys().hasAll(...) && keys().hasOnly(...)`. Every `update` invokes `isValid[Entity](incoming())` AND verifies `incoming().diff(existing()).affectedKeys().hasOnly(...)`.
5. **Path Variable Hardening**: Single-doc operations (`get`, `create`, `update`, `delete`) validate `isValidId()` (`^[a-zA-Z0-9_\-]+$`, `<= 128` chars), and date-keyed docs validate `^[0-9]{4}-[0-9]{2}-[0-9]{2}$`.
6. **Bounded Arrays & Strings**: Every string has an explicit `.size()` bound; every array has an explicit `.size() <= MAX` bound and element-type check when non-empty.
7. **Parent Existence Sync (Master Gate)**: Subcollection writes verify parent `/users/{userId}` exists (`exists(...) || existsAfter(...)` on create so first-sign-in `writeBatch` is atomic).
8. **Secure List Queries**: Every `allow list` verifies `isOwner(userId) && resource.data.ownerId == request.auth.uid`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **Cross-User Read (`GET /users/victimUid`)**: Authenticated as `attackerUid`, attempts to read victim's PII profile.
2. **Cross-User List (`LIST /users`)**: Authenticated as `attackerUid`, attempts to enumerate all users.
3. **Owner Spoofing (`CREATE /users/attackerUid/assignments/a1`)**: Sets `ownerId: "victimUid"`.
4. **Unverified Email Write (`CREATE /users/attackerUid/habits/h1`)**: Valid payload, but `request.auth.token.email_verified == false`.
5. **Shadow Field Injection (`CREATE /users/attackerUid`)**: Adds ghost field `isAdmin: true`.
6. **Immutable Owner Mutation (`UPDATE /users/attackerUid/assignments/a1`)**: Changes `ownerId` from `attackerUid` to `victimUid`.
7. **Forged Timestamp (`CREATE /users/attackerUid/mindsetLogs/2026-12-23`)**: Passes a client date instead of `request.time` for `createdAt` or `updatedAt`.
8. **ID Poisoning (`CREATE /users/attackerUid/modules/<200-char-invalid-id>`)**: Uses characters outside `^[a-zA-Z0-9_\-]+$` or exceeds 128 chars.
9. **Value Poisoning (`UPDATE /users/attackerUid/mindsetLogs/2026-12-23`)**: Sets `energy: 999` or `energy: "high"`.
10. **Unbounded String DoW (`CREATE /users/attackerUid/assignments/a2`)**: Supplies a 50,000-character `personalNote`.
11. **Unbounded Array DoW (`CREATE /users/attackerUid/habits/h2`)**: Supplies 200 items in `days` array (limit is 7).
12. **Orphaned Subcollection Write (`CREATE /users/attackerUid/exams/e1`)**: Writes subcollection doc without parent `/users/attackerUid` existing or in same batch.
