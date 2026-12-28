"use client";

import { useSearchParams } from "next/navigation";

// Fixed messages only: never print text taken from the URL.
const SIGNIN_ERRORS: Record<string, string> = {
  cancelled: "You cancelled the connection.",
  hevy: "Hevy returned an error. Please try again.",
  expired: "Sign-in expired. Please try again.",
  failed: "Could not finish connecting to Hevy. Please try again.",
};

/** What just happened (sign-in problem, data deleted), from the link that brought them here. */
export default function LandingNotice() {
  const q = useSearchParams();
  const error = q.get("error");
  return (
    <>
      {error && <div className="notice err">{Object.hasOwn(SIGNIN_ERRORS, error) ? SIGNIN_ERRORS[error] : SIGNIN_ERRORS.failed}</div>}
      {q.get("deleted") && <div className="notice ok">All your NextSet data has been deleted. To remove access fully, disconnect NextSet in your Hevy settings too.</div>}
      {q.get("signin") && <div className="notice">Connect your Hevy account to continue.</div>}
    </>
  );
}
