import { useRef, useState, type ComponentProps, type FormEvent } from "react";
import { Button, Submitting } from "./ui/button";

// State drives the indicator. A ref also rejects re-entry before React commits.
export function usePendingAction() {
  const lock = useRef(false);
  const [pending, setPending] = useState(false);
  async function perform(action: () => Promise<unknown>) {
    if (lock.current) return;
    lock.current = true;
    setPending(true);
    try {
      await action();
    } finally {
      lock.current = false;
      setPending(false);
    }
  }
  return { pending, perform };
}

export function AsyncButton({
  onClick,
  ...props
}: Omit<ComponentProps<typeof Button>, "onClick"> & {
  onClick: () => Promise<unknown>;
}) {
  const { pending, perform } = usePendingAction();
  return (
    <Button {...props} loading={pending} onClick={() => perform(onClick)} />
  );
}

export function AsyncForm({
  onSubmit,
  ...props
}: Omit<ComponentProps<"form">, "onSubmit"> & {
  onSubmit: (e: FormEvent<HTMLFormElement>) => Promise<unknown>;
}) {
  const { pending, perform } = usePendingAction();
  return (
    <Submitting.Provider value={pending}>
      <form
        {...props}
        aria-busy={pending}
        onSubmit={(e) => {
          e.preventDefault();
          void perform(() => onSubmit(e));
        }}
      />
    </Submitting.Provider>
  );
}
