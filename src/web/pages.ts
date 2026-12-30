import { useEffect, useRef, useState } from "preact/hooks";

const here = () => decodeURIComponent(location.hash.slice(1)) || null;

/**
 * Which page is open on a phone, kept in the address, so the phone's own way back works and a reload stays on it. Back
 * always goes to the home page, however many pages were opened after each other. null is the home page.
 */
export function usePages(staysOpen: (page: string | null) => boolean) {
  const [page, setPage] = useState(here);
  const now = useRef(page);
  const leaving = useRef(false);
  const show = (to: string | null) => {
    now.current = to;
    setPage(to);
  };
  useEffect(() => {
    const back = () => {
      // A swipe at the edge doesn't throw away what isn't saved.
      if (!leaving.current && staysOpen(now.current)) return history.pushState({ home: true }, "", `#${encodeURIComponent(now.current!)}`);
      leaving.current = false;
      show(here());
    };
    addEventListener("popstate", back);
    return () => removeEventListener("popstate", back);
  }, []);
  const open = (to: string | null) => {
    if (to === now.current) return;
    if (to === null && history.state?.home) {
      leaving.current = true;
      return history.back();
    }
    if (to === null) history.replaceState(null, "", location.pathname);
    else if (now.current === null) history.pushState({ home: true }, "", `#${encodeURIComponent(to)}`);
    else history.replaceState(history.state, "", `#${encodeURIComponent(to)}`);
    show(to);
  };
  return [page, open] as const;
}
