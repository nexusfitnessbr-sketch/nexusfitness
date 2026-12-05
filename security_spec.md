# NEXUSFIT Security Specification & Threat Invariants

## 1. Data Invariants

1. **Identity & Privilege Isolation**: No user may self-assign `role: 'admin'` or grant themselves an `admins/{uid}` record. Only verified bootstrap admin (`nexusfitnessbr@gmail.com` with `email_verified == true`) or existing admins may grant or revoke admin roles.
2. **PII Isolation**: User email addresses reside exclusively in `/users/{userId}` (readable only by owner or admin) and `/admins/{adminId}` (admin-only). Public chat and profiles never expose email addresses.
3. **Verified Chat Writes & Anti-Spam**: Visitors can read `/chatMessages`, but only authenticated, email-verified, non-banned users may create messages where `authorId == request.auth.uid`, `authorRole` matches actual privilege, `text` is 1–500 characters, and `createdAt == request.time`.
4. **Immutable Audit & Moderation**: Chat messages cannot be edited by third parties or even authors after posting; only admins can delete inappropriate messages. Sync logs cannot be updated once written.
5. **Server-Time Integrity**: All `createdAt`, `updatedAt`, and `fetchedAt` fields on client-submitted documents must equal `request.time`.

## 2. The "Dirty Dozen" Attack Payloads

1. **Privilege Escalation on Registration**: User creates `/users/{uid}` with `role: "admin"`.
2. **Self-Unbanning**: Banned user updates `/users/{uid}` or `/publicProfiles/{uid}` setting `banned: false`.
3. **Ghost Field Injection (Shadow Update)**: User sends `{ displayName: "Valid", isAdmin: true }` when updating `/users/{uid}`.
4. **Cross-User PII Read**: Authenticated non-admin attempts `get` on `/users/{otherUid}`.
5. **Blanket User List Scraping**: Authenticated non-admin attempts `list` on `/users` or `/publicProfiles`.
6. **Spoofed Chat Author**: User creates a chat message with `authorId: "someone_else"` or `authorRole: "admin"`.
7. **Oversized Payload / Denial of Wallet**: User sends a 10,000-character `text` in `/chatMessages` or a 2KB document ID.
8. **Unverified Email Chat Write**: Newly registered unverified user (`email_verified: false`) tries to post to `/chatMessages`.
9. **Spoofed Admin Email**: Attacker signs in with custom auth or unverified token claiming admin email without `email_verified: true`.
10. **Third-Party Chat Edit/Delete**: Member A tries to update or delete Member B's message in `/chatMessages`.
11. **Unauthorized News Injection**: Non-admin tries to write fabricated news to `/news/{id}`.
12. **Timestamp Backdating**: User submits `createdAt` in the past or future instead of `serverTimestamp()` (`request.time`).
