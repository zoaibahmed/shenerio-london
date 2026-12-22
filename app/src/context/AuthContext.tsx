import {notify} from "@/lib/notifications";
import "@/pages/CustomerAccount.css";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useCallback,
  type ReactNode,
} from "react";
import { Navigate } from "react-router";
import { api, abortSessionRequests, browserCookieSessions, cookieSessionMarker } from "@/lib/api";
export type AccountProfile = {
  _id: string;
  name?: string;
  email: string;
  role: string;
  addresses?: {
    name: string;
    line1: string;
    city: string;
    postcode: string;
    country: string;
  }[];
};
export type VerificationChallenge = {
  challengeId: string;
  maskedEmail: string;
  expiresAt: string;
  resendAt: string;
};
type State = {
  status: "checking" | "authenticated" | "unauthenticated" | "error";
  user: AccountProfile | null;
  message: string;
};
type AuthValue = State & {
  challenge: VerificationChallenge | null;
  start: (
    register: boolean,
    fields: { email: string; password: string; name?: string },
  ) => Promise<void>;
  verify: (code: string) => Promise<void>;
  resend: () => Promise<void>;
  cancelVerification: () => void;
  signOut: () => Promise<void>;
  clearSession: () => void;
  retry: () => void;
  updateProfile: (profile: AccountProfile) => void;
};
const AuthContext = createContext<AuthValue | null>(null);
const validations = new Map<string, Promise<AccountProfile>>();
function validate(token: string) {
  let pending = validations.get(token);
  if (!pending) {
    pending = api<AccountProfile>("/users/me", "GET", undefined, browserCookieSessions?{}:{
      Authorization: "Bearer " + token,
    });
    validations.set(token, pending);
    void pending
      .finally(() => setTimeout(() => validations.delete(token), 0))
      .catch(() => {});
  }
  return pending;
}
function storedChallenge() {
  try {
    const value = JSON.parse(
      sessionStorage.getItem("shenerio-pending-auth") || "null",
    );
    return value &&
      /^[a-f0-9]{64}$/.test(value.challengeId) &&
      typeof value.maskedEmail === "string"
      ? (value as VerificationChallenge)
      : null;
  } catch {
    return null;
  }
}
export const isStaff = (role?: string) =>
  [
    "ADMIN",
    "SUPER_ADMIN",
    "STORE_MANAGER",
    "ORDER_MANAGER",
    "CUSTOMER_SUPPORT",
    "CONTENT_MANAGER",
    "MARKET_STAFF",
  ].includes(role || "");
export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>(() => ({
      status: browserCookieSessions || sessionStorage.getItem("shenerio-session")
        ? "checking"
        : "unauthenticated",
      user: null,
      message: "",
    })),
    [challenge, setChallenge] = useState<VerificationChallenge | null>(
      storedChallenge,
    ),
    [revision, setRevision] = useState(0);
  const generation = useRef(0);
  function remember(value: VerificationChallenge | null) {
    setChallenge(value);
    if (value)
      sessionStorage.setItem("shenerio-pending-auth", JSON.stringify(value));
    else sessionStorage.removeItem("shenerio-pending-auth");
  }
  const restore = useCallback(async (token: string, version: number) => {
    try {
      const user = await validate(token);
      if (generation.current === version) {
        setState({ status: "authenticated", user, message: "" });
        return user;
      }
      return null;
    } catch (e) {
      if (generation.current !== version) return null;
      if ((e as { status?: number }).status === 401) {
        sessionStorage.removeItem("shenerio-session");
        localStorage.removeItem("shenerio-api-cart");
        setState({
          status: "unauthenticated",
          user: null,
          message: "Your session has expired. Please sign in again.",
        });
        window.dispatchEvent(new Event("shenerio:session"));
      } else
        setState({
          status: "error",
          user: null,
          message: "We could not check your session. Please retry.",
        });
      return null;
    }
  }, []);
  useEffect(() => {
    const token = sessionStorage.getItem("shenerio-session"),
      version = generation.current;
    let active = true;
    if (token||browserCookieSessions)
      void validate(token??cookieSessionMarker)
        .then((user) => {
          if (active && version === generation.current){
            if(browserCookieSessions)sessionStorage.setItem('shenerio-session',cookieSessionMarker);
            setState({ status: "authenticated", user, message: "" });
          }
        })
        .catch((error: {status?:number}) => {
          if(browserCookieSessions&&active&&version===generation.current&&error.status===401){
            sessionStorage.removeItem('shenerio-session');
            setState({status:'unauthenticated',user:null,message:''});
            return;
          }
          if (active && version === generation.current)
            setState({
              status: "error",
              user: null,
              message: "We could not check your session. Please retry.",
            });
        });
    return () => {
      active = false;
    };
  }, [revision]);
  useEffect(() => {
    const expired = () => {
      abortSessionRequests(sessionStorage.getItem("shenerio-session"));
      generation.current++;
      sessionStorage.removeItem("shenerio-session");
      localStorage.removeItem("shenerio-api-cart");
      setState({
        status: "unauthenticated",
        user: null,
        message: "Your session has expired. Please sign in again.",
      });
      window.dispatchEvent(new Event("shenerio:session"));
    };
    window.addEventListener("shenerio:auth-expired", expired);
    return () => window.removeEventListener("shenerio:auth-expired", expired);
  }, []);
  async function start(
    register: boolean,
    fields: { email: string; password: string; name?: string },
  ) {
    const result = await api<VerificationChallenge | { access_token: string } | { signed_in: true }>(
      register ? "/auth/register" : "/auth/login",
      "POST",
      fields,
    );
    setState((previous) => ({ ...previous, message: "" }));
    if ("signed_in" in result) await completeSignIn(cookieSessionMarker);
    else if ("access_token" in result) await completeSignIn(result.access_token);
    else remember(result);
  }
  async function completeSignIn(token: string) {
    sessionStorage.setItem("shenerio-session", token);
    remember(null);
    const version = ++generation.current;
    setState({ status: "checking", user: null, message: "" });
    const profile = await restore(token, version);
    if (profile) notify.success("Welcome back", isStaff(profile.role) ? "Your secure admin session is ready." : "You’re signed in. Your account is ready.");
    window.dispatchEvent(new Event("shenerio:session"));
  }
  async function verify(code: string) {
    if (!challenge) throw Error("Please sign in again.");
    const result = await api<{ access_token?: string;signed_in?:boolean }>(
      "/auth/otp/verify", "POST", { challengeId: challenge.challengeId, code },
    );
    const session=browserCookieSessions&&result.signed_in?cookieSessionMarker:result.access_token;
    if(!session)throw new Error('Sign-in could not be completed. Please try again.');
    await completeSignIn(session);
  }
  async function resend() {
    if (!challenge) throw Error("Please sign in again.");
    remember(
      await api<VerificationChallenge>("/auth/otp/resend", "POST", {
        challengeId: challenge.challengeId,
      }),
    );
  }
  async function signOut() {
    const previous = state;
    setState({ status: "checking", user: null, message: "" });
    abortSessionRequests(sessionStorage.getItem("shenerio-session"));
    window.dispatchEvent(new Event("shenerio:staff-signout"));
    try {
      await api("/auth/logout", "POST", {});
    } catch (error) {
      setState(previous);
      window.dispatchEvent(new Event("shenerio:session"));
      throw error;
    }
    generation.current++;
    sessionStorage.removeItem("shenerio-session");
    localStorage.removeItem("shenerio-api-cart");
    remember(null);
    setState({
      status: "unauthenticated",
      user: null,
      message: "",
    });
    window.dispatchEvent(new Event("shenerio:session"));
    notify.success("Signed out securely", "Your session has ended on this device.");
  }
  return (
    <AuthContext.Provider
      value={{
        ...state,
        challenge,
        start,
        verify,
        resend,
        cancelVerification: () => remember(null),
        signOut,
        clearSession: () => {
          abortSessionRequests(sessionStorage.getItem("shenerio-session"));
          generation.current++;
          sessionStorage.removeItem("shenerio-session");
          localStorage.removeItem("shenerio-api-cart");
          remember(null);
          setState({ status: "unauthenticated", user: null, message: "" });
          window.dispatchEvent(new Event("shenerio:staff-signout"));
          window.dispatchEvent(new Event("shenerio:session"));
        },
        retry: () => {
          setState({ status: "checking", user: null, message: "" });
          setRevision((n) => n + 1);
        },
        updateProfile: (user) =>
          setState((previous) =>
            previous.status === "authenticated" &&
            previous.user?._id === user._id &&
            sessionStorage.getItem("shenerio-session")
              ? { status: "authenticated", user, message: "" }
              : previous,
          ),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
export function useAuth() {
  const auth = useContext(AuthContext);
  if (!auth) throw Error("AuthProvider is required");
  return auth;
}
export function SessionStatus() {
  const auth = useAuth();
  return (
    <section className="account-experience">
      <div className="account-shell" role="status">
        <p className="account-kicker">SHENERIO LONDON</p>
        <h1>
          {auth.status === "error"
            ? "A moment to reconnect."
            : "Opening your account."}
        </h1>
        <p>
          {auth.status === "error"
            ? auth.message
            : "Checking your secure session…"}
        </p>
        {auth.status === "error" && (
          <button className="account-primary" onClick={auth.retry}>
            Retry connection
          </button>
        )}
      </div>
    </section>
  );
}
export function AdminAccess({ children }: { children: ReactNode }) {
  const auth = useAuth();
  if (auth.status === "checking" || auth.status === "error")
    return <SessionStatus />;
  if (auth.status !== "authenticated")
    return <Navigate to="/account?next=admin" replace />;
  if (!isStaff(auth.user?.role)) return <Navigate to="/account" replace />;
  return children;
}
