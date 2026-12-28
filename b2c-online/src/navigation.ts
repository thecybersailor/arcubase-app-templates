import { useLayoutEffect, useState, useRef } from "react";

export const orderHref = (id: string) => "#Orders/" + encodeURIComponent(id);
export const productHref = (id: string, variantId?: string) =>
  "#Products/" +
  encodeURIComponent(id) +
  (variantId ? "?variant=" + encodeURIComponent(variantId) : "");

const pathOf = (hash: string) => hash.split("?")[0];
const parameters = () =>
  new URLSearchParams(location.hash.slice(pathOf(location.hash).length + 1));
export const queryParam = (name: string) => parameters().get(name) ?? "";

export function setParam(name: string, value: string) {
  const params = parameters();
  if (value) params.set(name, value);
  else params.delete(name);
  history.replaceState(
    history.state,
    "",
    (pathOf(location.hash) || "#Home") + (params.size ? "?" + params : ""),
  );
  window.dispatchEvent(new Event("workspacequerychange"));
}

export function replacePage(href: string) {
  history.replaceState({ ...history.state, scrollY: 0 }, "", href);
  window.dispatchEvent(new Event("workspacequerychange"));
}

export function goBack(parent: string) {
  if (history.state?.workspaceIndex > 0) history.back();
  else location.hash = encodeURIComponent(parent);
}

export function useUnsavedChanges(dirty: boolean) {
  useLayoutEffect(() => {
    if (!dirty) return;
    function unload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    function confirmExit(event: Event) {
      event.preventDefault();
    }
    window.addEventListener("beforeunload", unload);
    window.addEventListener("workspaceleave", confirmExit);
    return () => {
      window.removeEventListener("beforeunload", unload);
      window.removeEventListener("workspaceleave", confirmExit);
    };
  }, [dirty]);
}

function mayLeave() {
  return window.dispatchEvent(
    new Event("workspaceleave", { cancelable: true }),
  );
}

export function useWorkspaceHash() {
  const [hash, setHash] = useState(location.hash);
  const scrollTarget = useRef(0);
  const [pending, setPending] = useState<{ proceed: () => void } | null>(null);
  function requestLeave(proceed: () => void) {
    if (mayLeave()) proceed();
    else setPending({ proceed });
  }
  useLayoutEffect(() => {
    const restore = history.scrollRestoration;
    history.scrollRestoration = "manual";
    let index = history.state?.workspaceIndex ?? 0;
    let current = location.hash;
    let approved: string | undefined;
    const positions = new Map<number, number>();
    history.replaceState({ ...history.state, workspaceIndex: index }, "");
    const remember = () => positions.set(index, window.scrollY);
    function queryChanged(event?: Event) {
      if (event && pathOf(current) !== pathOf(location.hash)) {
        positions.delete(index);
        scrollTarget.current = 0;
      }
      current = location.hash;
      setHash(current);
    }
    function navigate() {
      if (current === location.hash) return;
      // Native fragment links create a fresh entry. Traversals reuse its index.
      const fresh = history.state?.workspaceIndex == null;
      const next = fresh ? index + 1 : history.state.workspaceIndex;
      if (
        pathOf(current) !== pathOf(location.hash) &&
        approved !== location.hash &&
        !mayLeave()
      ) {
        // Restore the editor's URL while the dialog is open. Replay only the confirmed traversal.
        const target = location.hash;
        const delta = next - index;
        history.go(-delta);
        setPending({
          proceed: () => {
            approved = target;
            history.go(delta);
          },
        });
        return;
      }
      approved = undefined;
      setPending(null);
      index = next;
      if (fresh) {
        positions.delete(index);
        history.replaceState({ ...history.state, workspaceIndex: index }, "");
      }
      scrollTarget.current =
        positions.get(index) ?? history.state?.scrollY ?? 0;
      queryChanged();
    }
    window.addEventListener("scroll", remember);
    window.addEventListener("workspacequerychange", queryChanged);
    window.addEventListener("hashchange", navigate);
    function persist(event: MouseEvent) {
      const link =
        event.target instanceof Element
          ? event.target.closest<HTMLAnchorElement>('a[href^="#"]')
          : null;
      if (
        !link ||
        event.defaultPrevented ||
        event.button !== 0 ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey ||
        link.target ||
        link.hasAttribute("download")
      )
        return;
      history.replaceState({ ...history.state, scrollY: window.scrollY }, "");
      const target = link.hash;
      // Confirm before adding a link entry, preserving any forward history on cancel.
      if (pathOf(current) !== pathOf(target) && !mayLeave()) {
        event.preventDefault();
        setPending({
          proceed: () => {
            approved = target;
            location.hash = target;
          },
        });
      }
    }
    document.addEventListener("click", persist, true);
    return () => {
      history.scrollRestoration = restore;
      window.removeEventListener("scroll", remember);
      window.removeEventListener("workspacequerychange", queryChanged);
      window.removeEventListener("hashchange", navigate);
      document.removeEventListener("click", persist, true);
    };
  }, []);
  useLayoutEffect(() => {
    window.scrollTo(0, scrollTarget.current);
  }, [pathOf(hash)]);
  return {
    hash: hash || "#Home",
    requestLeave,
    pending,
    cancelLeave: () => setPending(null),
  };
}
