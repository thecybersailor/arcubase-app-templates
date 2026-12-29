import {
  Check,
  ChevronsUpDown,
  Languages,
  LogOut,
  UserRound,
} from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useI18n, languages } from "../i18n";
import { Button } from "./ui/button.js";

type Props = {
  user?: string;
  role?: string;
  className?: string;
  onLogout?: () => void;
  logoutDisabled?: boolean;
};

export function UserMenu({
  user,
  role,
  className,
  onLogout,
  logoutDisabled,
}: Props) {
  const { locale, t, change } = useI18n();
  const label = user ? t("User menu, {name}", { name: user }) : t("User menu");
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        {role !== undefined && user ? (
          <button type="button" className="ws-user" aria-label={label}>
            <span>{Array.from(user)[0].toUpperCase()}</span>
            <span>
              <strong title={user}>{user}</strong>
              <small>{role}</small>
            </span>
            <ChevronsUpDown
              size={15}
              className="ml-auto shrink-0 text-muted-foreground"
              aria-hidden
            />
          </button>
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={className}
            aria-label={label}
          >
            <UserRound aria-hidden />
          </Button>
        )}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className="ws-user-menu"
          side="top"
          align="start"
          sideOffset={4}
          collisionPadding={8}
          aria-label={label}
        >
          <DropdownMenu.Label className="ws-language-label">
            <Languages size={16} aria-hidden />
            {t("Language")}
          </DropdownMenu.Label>
          <DropdownMenu.RadioGroup value={locale} aria-label={t("Language")}>
            {languages.map(({ value, label }) => (
              <DropdownMenu.RadioItem
                key={value}
                value={value}
                lang={value}
                onSelect={() => change(value)}
              >
                {label}
                <DropdownMenu.ItemIndicator className="ml-auto">
                  <Check size={16} aria-hidden />
                </DropdownMenu.ItemIndicator>
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
          {onLogout && (
            <>
              <DropdownMenu.Separator className="my-1 h-px bg-stone-200" />
              <DropdownMenu.Item disabled={logoutDisabled} onSelect={onLogout}>
                <LogOut size={16} aria-hidden />
                {t("Sign out")}
              </DropdownMenu.Item>
            </>
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
