export {};

declare global {
  interface Window {
    idealDesktop?: {
      isElectron: boolean;
      signInWithGoogle: () => Promise<{
        idToken?: string;
        accessToken?: string;
        cancelled?: boolean;
        error?: string;
      }>;
    };
    idealAuthBridge?: {
      complete: (payload: { idToken?: string; accessToken?: string }) => void;
      fail: (message: string) => void;
    };
  }
}
