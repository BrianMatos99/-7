import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { recordDatabaseError } from './syncQueue';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface BatchOperationDebugInfo {
  operation: 'create' | 'update' | 'set' | 'delete';
  collection: string;
  path: string;
}

export interface FirestoreErrorInfo {
  error: string;
  errorCode?: string;
  operationType: OperationType;
  path: string | null;
  batchOperations?: BatchOperationDebugInfo[];
  payloadSummary?: Record<string, unknown>;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function getFriendlyFirestoreError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  const lower = raw.toLowerCase();
  if (lower.includes('permission-denied') || lower.includes('missing or insufficient permissions')) {
    if (auth.currentUser && auth.currentUser.emailVerified === false) {
      return 'Sua conta precisa estar com o e-mail verificado para salvar dados.';
    }
    return 'Sem permissão no banco de dados para esta operação. Verifique se você está conectado na conta correta.';
  }
  if (lower.includes('unauthenticated')) {
    return 'Sessão expirada. Faça login novamente com sua conta Google.';
  }
  if (lower.includes('offline') || lower.includes('unavailable') || lower.includes('network')) {
    return 'Sem conexão com o servidor. Verifique sua internet e tente novamente.';
  }
  if (lower.includes('resource-exhausted') || lower.includes('quota')) {
    return 'Limite diário de gravações do banco atingido. Tente novamente mais tarde.';
  }
  if (lower.includes('invalid-argument') || lower.includes('failed-precondition')) {
    return 'Dados inválidos ou inconsistentes para gravação. Revise os campos preenchidos.';
  }
  return `Erro ao salvar no banco de dados: ${raw}`;
}

export function logFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
  extraDetails?: {
    batchOperations?: BatchOperationDebugInfo[];
    payloadSummary?: Record<string, unknown>;
    stageLabel?: string;
  }
): FirestoreErrorInfo {
  const firebaseCode =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : undefined;
  const firebaseMessage = error instanceof Error ? error.message : String(error);

  const errInfo: FirestoreErrorInfo = {
    error: firebaseMessage,
    ...(firebaseCode ? { errorCode: firebaseCode } : {}),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
    ...(extraDetails?.batchOperations ? { batchOperations: extraDetails.batchOperations } : {}),
    ...(extraDetails?.payloadSummary ? { payloadSummary: extraDetails.payloadSummary } : {}),
  };

  const inferredCollection =
    extraDetails?.batchOperations?.[0]?.collection ||
    (path ? path.split('/').filter(Boolean).slice(-2, -1)[0] || path : 'firestore');

  recordDatabaseError({
    operationType,
    collection: inferredCollection,
    path,
    code: firebaseCode || 'firestore-error',
    message: firebaseMessage,
    friendlyMessage: getFriendlyFirestoreError(error),
    stageLabel: extraDetails?.stageLabel,
    payloadSummary: extraDetails?.payloadSummary,
    batchOperations: extraDetails?.batchOperations,
  });

  console.error('[Firebase Debug] Erro Firestore:', {
    operationType,
    path,
    firebaseCode: firebaseCode || 'unknown',
    firebaseMessage,
    ...(extraDetails?.stageLabel ? { stageLabel: extraDetails.stageLabel } : {}),
    ...(extraDetails?.batchOperations ? { batchOperations: extraDetails.batchOperations } : {}),
    ...(extraDetails?.payloadSummary ? { payloadSummary: extraDetails.payloadSummary } : {}),
    rawError: error,
  });
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  return errInfo;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo = logFirestoreError(error, operationType, path);
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Verifique a configuração do Firebase: cliente offline.');
    }
  }
}

testConnection();
