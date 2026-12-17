# Security Specification — LentePro Gestão Óptica

## 1. Data Invariants
1. Every top-level `/shops/{shopId}` document belongs strictly to a single verified `ownerId` matching `request.auth.uid`.
2. Every subcollection document (`stores`, `staff`, `customers`, `customerDocuments`, `prescriptions`, `serviceOrders`, `products`, `sales`, `installments`, `billingRules`, `promotions`, `appointments`, `salesGoals`, `staffGoals`, `postSales`, `cashRegisters`, `payables`, `auditLogs`, `commissionPayouts`) enforces the Master Gate against `/shops/{shopId}` (`get()` confirms `ownerId == request.auth.uid`) and carries an immutable `ownerId` matching `request.auth.uid`.
3. Every `allow list` rule evaluates `resource.data.ownerId == request.auth.uid` so queries never rely on client filtering.
4. Every string field is bounded by explicit `.size()` limits; document IDs must match `^[a-zA-Z0-9_\-]+$` and length `<= 128`.
5. `createdAt` and `updatedAt` are strictly enforced against `request.time`; `createdAt` and `ownerId` are immutable on update.
6. Terminal states (`serviceOrders.status` in `['entregue', 'cancelado']`, `sales.status == 'cancelado'`, `installments.status == 'pago'`, `commissionPayouts.status == 'pago'`) cannot be mutated by standard users once reached (admin override only).

## 2. The "Dirty Dozen" Payloads
1. **Identity Spoofing on Shop Create**: `ownerId: "victim-uid"` -> Rejected (`incoming().ownerId == request.auth.uid`).
2. **Unverified Email Write**: `request.auth.token.email_verified = false` -> Rejected (`isVerifiedUser()`).
3. **Shadow Field Injection on Customer**: Extra field `isVip: true` -> Rejected (`keys().hasOnly(...)`).
4. **ID Poisoning**: Document ID `customerId` of 1,500 chars or containing spaces/`$` -> Rejected (`isValidId()`).
5. **Client Timestamp Forgery**: `createdAt: "2020-01-01T00:00:00Z"` -> Rejected (`incoming().createdAt == request.time`).
6. **Immutable Owner Tampering**: Updating `ownerId` on an existing `serviceOrder` -> Rejected (`incoming().ownerId == existing().ownerId`).
7. **Orphan Subcollection Write**: Creating a `product` under a non-existent `/shops/fakeShop` -> Rejected (Master Gate `exists`/`get`).
8. **Cross-Tenant List Query**: Listing `/shops/otherShop/customers` without `ownerId == request.auth.uid` -> Rejected (`resource.data.ownerId == request.auth.uid`).
9. **Terminal State Bypass**: Changing a `serviceOrder` from `entregue` back to `orcamento` -> Rejected (terminal state lock).
10. **Invalid Enum Injection**: Setting `paymentMethod: "crypto"` on a `sale` -> Rejected (enum validation).
11. **Value Type Poisoning**: Setting `totalAmount: "9999"` (string) instead of number on `sale` -> Rejected (`is number`).
12. **Oversized Note Exhaustion**: Injecting a 10KB string into `notes` -> Rejected (`notes.size() <= 500`).
