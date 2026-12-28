import { errorMessage } from "./locales/messages";
import { useI18n } from "./i18n";
import { Label } from "./components/ui/label";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogHeader,
  DialogFooter,
} from "./components/ui/dialog";
import { Button } from "./components/ui/button";
import { Input } from "./components/ui/input";
import "./dialogs.css";

function useReturnFocus() {
  const target = useRef<HTMLElement | null>(null);
  return {
    onOpenAutoFocus: () => {
      target.current = document.activeElement as HTMLElement;
    },
    onCloseAutoFocus: (e: Event) => {
      e.preventDefault();
      if (target.current?.isConnected)
        target.current.focus({ preventScroll: true });
    },
  };
}

export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const { t: tr } = useI18n();

  const focus = useReturnFocus();
  const [error, setError] = useState("");
  useEffect(() => {
    const notify = (e: Event) => {
      if (e instanceof CustomEvent && typeof e.detail === "string")
        setError(e.detail);
    };
    window.addEventListener("mes:error", notify);
    return () => window.removeEventListener("mes:error", notify);
  }, []);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        {...focus}
        className="mes mes-dialog"
        aria-describedby={undefined}
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogHeader className="modal-head">
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        {children}
        {error && (
          <p className="dialog-error" role="alert">
            {errorMessage(tr, error)}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}

type Ask = (message: string, label?: string) => Promise<string | null>;
type Request = {
  message: string;
  label?: string;
  resolve: (value: string | null) => void;
};
const AskContext = createContext<Ask | null>(null);
export function useAsk() {
  const ask = useContext(AskContext);
  if (!ask) throw new Error("Missing confirmation provider");
  return ask;
}
export function ConfirmationProvider({ children }: { children: ReactNode }) {
  const { t: tr } = useI18n();

  const [request, setRequest] = useState<Request | null>(null);
  const focus = useReturnFocus();
  const ask: Ask = (message, label) =>
    new Promise((resolve) => setRequest({ message, label, resolve }));
  function finish(answer: string | null) {
    request?.resolve(answer);
    setRequest(null);
  }
  return (
    <AskContext.Provider value={ask}>
      {children}
      {request && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) finish(null);
          }}
        >
          <DialogContent
            {...focus}
            role="alertdialog"
            className="mes mes-dialog mes-confirm"
            showCloseButton={false}
            onInteractOutside={(e) => e.preventDefault()}
          >
            <DialogHeader>
              <DialogTitle>
                {request.label ? tr("暂停作业") : tr("确认操作")}
              </DialogTitle>
              <DialogDescription>{request.message}</DialogDescription>
            </DialogHeader>
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                const answer = request.label
                  ? String(new FormData(e.currentTarget).get("answer")).trim()
                  : "confirmed";
                if (answer) finish(answer);
              }}
            >
              {request.label && (
                <Label>
                  {request.label}
                  <Input
                    name="answer"
                    required
                    pattern=".*\S.*"
                    maxLength={1024}
                  />
                </Label>
              )}
              <DialogFooter>
                <Button
                  variant="outline"
                  type="button"
                  onClick={() => finish(null)}
                >
                  {tr("取消")}
                </Button>
                <Button type="submit">{tr("确认")}</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </AskContext.Provider>
  );
}
