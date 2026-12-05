import { useEffect, useRef } from 'react';
import {
  handleFirestoreApiRequest,
  handleFirestoreFileUpload,
  isFirestoreCloudActive,
  subscribeRealtimeDb,
} from './firestoreStore';

// In-memory session token store (never persisted to localStorage or sessionStorage)
let authToken: string | null = null;

export function setAuthToken(token: string | null) {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

export function useRealtimeRefresh(callback: () => void | Promise<void>) {
  const cbRef = useRef(callback);
  cbRef.current = callback;

  useEffect(() => {
    return subscribeRealtimeDb(() => {
      void cbRef.current();
    });
  }, []);
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  if (isFirestoreCloudActive() && path.startsWith('/api/') && !path.startsWith('/api/auth/')) {
    return handleFirestoreApiRequest<T>(path, options);
  }

  const headers = new Headers(options.headers || {});
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    ...options,
    headers,
  });

  const text = await res.text();
  let data: unknown = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }

  if (!res.ok) {
    const errMsg =
      (data as { error?: string })?.error ||
      `Request failed (${res.status})`;
    throw new Error(errMsg);
  }

  return data as T;
}

export async function apiUploadFiles<T>(
  path: string,
  files: File[],
  extraFields: Record<string, string> = {}
): Promise<T> {
  if (isFirestoreCloudActive() && path.startsWith('/api/')) {
    return handleFirestoreFileUpload<T>(path, files, extraFields);
  }

  const formData = new FormData();
  for (const file of files) {
    formData.append('files', file);
  }
  for (const [k, v] of Object.entries(extraFields)) {
    formData.append(k, v);
  }
  return apiRequest<T>(path, {
    method: 'POST',
    body: formData,
  });
}
