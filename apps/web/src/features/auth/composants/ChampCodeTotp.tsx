'use client';

import { REGEXP_ONLY_DIGITS } from 'input-otp';

import { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot } from '@/components/ui/input-otp';

/** Saisie d'un code TOTP à 6 chiffres (saisie automatique du code à usage unique activée). */
export function ChampCodeTotp({
  id,
  valeur,
  surChangement,
  surComplet,
  invalide,
  descriptionId,
  desactive,
}: {
  id: string;
  valeur: string;
  surChangement: (v: string) => void;
  surComplet?: (v: string) => void;
  invalide?: boolean;
  descriptionId?: string;
  desactive?: boolean;
}) {
  return (
    <InputOTP
      id={id}
      maxLength={6}
      pattern={REGEXP_ONLY_DIGITS}
      inputMode="numeric"
      autoComplete="one-time-code"
      value={valeur}
      onChange={surChangement}
      onComplete={surComplet}
      disabled={desactive}
      aria-invalid={invalide || undefined}
      aria-describedby={descriptionId}
      containerClassName="justify-center"
    >
      <InputOTPGroup>
        <InputOTPSlot index={0} className="size-11" />
        <InputOTPSlot index={1} className="size-11" />
        <InputOTPSlot index={2} className="size-11" />
      </InputOTPGroup>
      <InputOTPSeparator />
      <InputOTPGroup>
        <InputOTPSlot index={3} className="size-11" />
        <InputOTPSlot index={4} className="size-11" />
        <InputOTPSlot index={5} className="size-11" />
      </InputOTPGroup>
    </InputOTP>
  );
}
