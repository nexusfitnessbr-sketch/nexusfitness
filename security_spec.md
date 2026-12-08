# NEXUSFIT Security Specification & Threat Invariants

## 1. Data Invariants

1. **Identity & Privilege Isolation**: No user may self-assign `role: 'admin'` or grant themselves an `admins/{uid}` record. Only verified bootstrap admin (`nexusfitnessbr@gmail.com` with `email_verified == true`) or existing admins may grant or revoke admin roles.
2. **PII Isolation**: User email addresses reside exclusively in `/users/{userId}` (readable only by owner or admin), `/admins/{adminId}` (admin-only), and `/centralMemberships/{memberId}` (readable only by owner, verified Central Fitness leads, or admin). Public chat and profiles never expose email addresses.
3. **Verified Chat Writes & Anti-Spam**: Visitors can read `/chatMessages`, but only authenticated, email-verified, non-banned users may create messages where `authorId == request.auth.uid`, `authorRole` matches actual privilege, `text` is 1–500 characters, and `createdAt == request.time`.
4. **Immutable Audit & Moderation**: Chat messages cannot be edited by third parties or even authors after posting; only admins can delete inappropriate messages. Sync logs cannot be updated once written.
5. **Server-Time Integrity**: All `createdAt`, `updatedAt`, and `fetchedAt` fields on client-submitted documents must equal `request.time`.
6. **Central Fitness Area Isolation**: Each designated area lead (`wsoaresdeoliveira18@gmail.com` for `treinamento`, `douglaseduardo104@gmail.com` for `nutricao`, `matheusharry201@gmail.com` for `marketing`) requires `email_verified == true` and can manage ONLY their assigned category and student entitlements for that category. Only `nexusfitnessbr@gmail.com` / listed admins hold global access across all three areas.
7. **Student Private Workspace Isolation**: Students can read ONLY their own training protocols, nutrition plans, evolution entries, and scheduled consultations (`studentUid == request.auth.uid`). Students cannot forge `professionalNotes` or `reviewedBy` fields, nor self-grant `treinamentoEnabled`, `nutricaoEnabled`, or `marketingEnabled` flags.
8. **VIP & Profile Isolation**: Users can read ONLY their own `/vipAccess/{uid}` record and can never create, modify, or delete VIP status. Regular active purchases never grant VIP status. In user profile edits, users may only update `photoURL` and `displayName` (never `email`, `role`, `banned`, or `uid`).

## 2. The "Dirty Dozen" Attack Payloads

1. **Privilege Escalation on Registration**: User creates `/users/{uid}` with `role: "admin"`.
2. **Self-Unbanning**: Banned user updates `/users/{uid}` or `/publicProfiles/{uid}` setting `banned: false`.
3. **Ghost Field Injection (Shadow Update)**: User sends `{ displayName: "Valid", isAdmin: true }` when updating `/users/{uid}`.
4. **Cross-User PII Read**: Authenticated non-admin attempts `get` on `/users/{otherUid}` or `/centralMemberships/{otherUid}`.
5. **Blanket User List Scraping**: Authenticated non-admin attempts `list` on `/users`, `/publicProfiles`, `/trainingProtocols`, `/nutritionPlans`, `/evolutionEntries`, `/meetConsultations`, or `/vipAccess`.
6. **Spoofed Chat Author**: User creates a chat message with `authorId: "someone_else"` or `authorRole: "admin"`.
7. **Oversized Payload / Denial of Wallet**: User sends a 10,000-character `text` in `/chatMessages` or a 2KB document ID.
8. **Unverified Email Chat Write**: Newly registered unverified user (`email_verified: false`) tries to post to `/chatMessages` or access Central Fitness writes.
9. **Spoofed Admin or Lead Email**: Attacker signs in claiming admin or category lead email without `email_verified: true`.
10. **Cross-Area Lead Escalation**: `treinamento` lead tries to modify `/nutritionPlans`, `/marketingMaterials`, or `nutricaoEnabled` on `/centralMemberships/{uid}`.
11. **Student Self-Entitlement Escalation**: Student creates or updates `/centralMemberships/{uid}` setting `treinamentoEnabled: true` or `marketingEnabled: true`.
12. **Timestamp Backdating & Professional Note Forgery**: Student submits past `createdAt` or sets `professionalNotes` / `reviewedBy` on `/evolutionEntries`.
13. **Self-Granted VIP Access**: Non-admin user attempts to create or update `/vipAccess/{uid}` setting `active: true` or stripping `expiresAt`.
