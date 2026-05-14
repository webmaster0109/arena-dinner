/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface GoogleCredentialResponse {
  credential: string;
  select_by?: string;
  clientId?: string;
}

interface GoogleIdConfiguration {
  client_id: string;
  callback: (response: GoogleCredentialResponse) => void;
  auto_select?: boolean;
  cancel_on_tap_outside?: boolean;
}

interface GoogleSignInButtonConfiguration {
  type?: 'standard' | 'icon';
  theme?: 'outline' | 'filled_blue' | 'filled_black';
  size?: 'large' | 'medium' | 'small';
  text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
  shape?: 'rectangular' | 'pill' | 'circle' | 'square';
  logo_alignment?: 'left' | 'center';
  width?: string;
}

interface GoogleAccountsIdApi {
  initialize: (config: GoogleIdConfiguration) => void;
  renderButton: (parent: HTMLElement, options: GoogleSignInButtonConfiguration) => void;
  cancel: () => void;
}

interface GoogleAccountsApi {
  id: GoogleAccountsIdApi;
}

interface GoogleApi {
  accounts: GoogleAccountsApi;
}

interface Window {
  google?: GoogleApi;
  FB: fb.FacebookStatic;
  fbAsyncInit?: () => void;
  __ARENA_UPDATE_SW__?: (reloadPage?: boolean) => Promise<void>;
}

declare namespace fb {
  interface AuthResponse {
    accessToken: string;
    expiresIn: number;
    signedRequest: string;
    userID: string;
  }

  interface StatusResponse {
    status: 'connected' | 'not_authorized' | 'unknown';
    authResponse: AuthResponse | null;
  }

  interface LoginOptions {
    scope?: string;
    return_scopes?: boolean;
    auth_type?: string;
  }

  interface InitParams {
    appId: string;
    cookie?: boolean;
    xfbml?: boolean;
    version: string;
  }

  interface FacebookStatic {
    init(params: InitParams): void;
    login(callback: (response: StatusResponse) => void, options?: LoginOptions): void;
    logout(callback?: (response: StatusResponse) => void): void;
    getLoginStatus(callback: (response: StatusResponse) => void): void;
  }
}
