"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey, Transaction } from "@solana/web3.js";
import { WalletButton } from "@/components/WalletButton";
import {
  ClaimSendError,
  sendClaimTransaction,
  waitForNetwork,
} from "@/lib/claim-client";
import { formatSol } from "@/lib/funds";
import { buildCreateDropInstruction } from "@/lib/program-client";
import { sendFailureCopy } from "@/lib/wallet-errors";

type DropKind = "WAITLIST" | "EVENT_PASS";
type FieldName =
  | "type"
  | "title"
  | "description"
  | "slug"
  | "image"
  | "secret"
  | "basePriceSol"
  | "maxSupply";
type FieldErrors = Partial<Record<FieldName, string>>;
type Phase =
  "form" | "creating" | "signing" | "confirming" | "publishing" | "done";

/** DropAccount size: 8 byte discriminator + `DropAccount::INIT_SPACE` in programs/vouch/src/state.rs. */
const DROP_ACCOUNT_SPACE = 180;
/** One signature at the base network fee. */
const BASE_FEE_LAMPORTS = 5_000n;
const SLUG_FROM_TITLE_MAX = 32;

const COPY = {
  typeLegend: "What are you creating?",
  waitlist: "Gated Waitlist / Secret Link / Perk",
  eventPass: "Anti-Scalper Event / Merch Pass",
  waitlistHint:
    "Verified people unlock a secret link or perk that only they can see.",
  eventHint:
    "Sell passes at a fair price. Bots pay more, so real fans get in first.",
  title: "Title",
  description: "Description",
  image: "Image (optional)",
  imageHint: "PNG, JPEG or WebP, up to 1 MB.",
  slug: "Link name",
  slugHint: "Lowercase letters, numbers and dashes, up to 32 characters.",
  secret: "Secret link or perk",
  secretHint:
    "Only people who claim can see this. Only a fingerprint of it goes on the network.",
  price: "Price in SOL",
  priceHint: "For example 0.05. At least 0.001 SOL.",
  supply: "Number of passes",
  quoting: "Show token price guides",
  quotingHint:
    "Buyers also see the price in other tokens. It is a guide only. Payment is always in SOL.",
  supplyHint: "A whole number from 1 to 1,000,000.",
  submit: "Create drop",
  wrongWallet:
    "The connected wallet is not the wallet you signed in with. Switch wallets to continue.",
  connect: "Connect the wallet you signed in with, then create your drop.",
  badge: "Devnet test funds",
  estimateHeading: "Estimated cost",
  estimateLoading: "Working out the cost",
  estimateFail:
    "We couldn't work out the cost. The network will show the exact amount before you approve.",
  estimateNote:
    "This is a one-time fee, paid with test funds. Rent is held by the network for your drop.",
  tryAgain: "Try again",
  declinedKeep: "Your drop details are saved. Try again when you are ready.",
  noSigning:
    "This wallet can't sign transactions, so it can't be used to create a drop.",
  txFailed:
    "The network didn't confirm your transaction. Nothing was charged. Try again.",
  hashMismatch:
    "We couldn't prepare your drop safely. Reload the page and try again.",
  generic: "Something went wrong. Try again.",
  network: "We couldn't reach Vouch. Check your connection and try again.",
  doneHeading: "Your drop is live",
  dropUrl: "Drop link",
  blinkUrl: "Blink link",
  blinkHint: "Paste this where Blinks are supported, such as dial.to.",
  copy: "Copy",
  copied: "Copied",
  copyFailed: "Copy failed. Select the link and copy it by hand.",
  steps: {
    creating: "Saving your drop details",
    signing: "Waiting for your approval in your wallet",
    confirming: "Confirming on the network",
    publishing: "Publishing your drop",
  },
} as const;

const FIELD_ORDER: FieldName[] = [
  "type",
  "title",
  "description",
  "slug",
  "image",
  "secret",
  "basePriceSol",
  "maxSupply",
];
const MAX_IMAGE_BYTES = 1_048_576;
const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];

const buttonClass =
  "min-h-11 min-w-11 rounded-lg px-4 py-2 text-base font-medium focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60";
const primaryButton = `${buttonClass} bg-foreground text-background`;
const secondaryButton = `${buttonClass} border border-current`;
const inputClass =
  "min-h-11 w-full rounded-lg border border-neutral-500 bg-transparent px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-offset-2 aria-[invalid=true]:border-red-700";

interface Failure {
  message: string;
  requestId?: string;
}

interface CreatedDrop {
  id: string;
  slug: string;
  /** Set once the network transaction is sent, so a retry only repeats the later steps. */
  signature?: string;
  onNetwork?: boolean;
}

interface CreateResponseBody {
  id?: string;
  slug?: string;
  gatedContentHash?: string;
  code?: string;
  message?: string;
  fields?: Record<string, string>;
  requestId?: string;
}

function slugFromTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, SLUG_FROM_TITLE_MAX)
    .replace(/-+$/, "");
}

export async function sha256Bytes(text: string): Promise<Uint8Array> {
  const data = new Uint8Array(new ArrayBuffer(text.length * 3));
  const { written } = new TextEncoder().encodeInto(text, data);
  return new Uint8Array(
    await crypto.subtle.digest("SHA-256", data.subarray(0, written)),
  );
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Decimal SOL text to lamports, or null when it is not a plain amount. */
function parseSolToLamports(text: string): bigint | null {
  const m = /^(\d{1,9})(?:\.(\d{1,9}))?$/.exec(text.trim());
  return m
    ? BigInt(m[1]) * 1_000_000_000n + BigInt((m[2] ?? "").padEnd(9, "0"))
    : null;
}

function Field(props: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  children: (describedBy: string, invalid: boolean) => ReactNode;
}) {
  const hintId = `${props.id}-hint`;
  const errorId = `${props.id}-error`;
  const describedBy = [props.hint ? hintId : "", props.error ? errorId : ""]
    .filter(Boolean)
    .join(" ");
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={props.id} className="font-medium">
        {props.label}
      </label>
      {props.children(describedBy, Boolean(props.error))}
      {props.hint && (
        <p
          id={hintId}
          className="text-sm text-neutral-700 dark:text-neutral-300"
        >
          {props.hint}
        </p>
      )}
      {props.error && (
        <p
          id={errorId}
          className="text-sm font-medium text-red-700 dark:text-red-400"
        >
          {props.error}
        </p>
      )}
    </div>
  );
}

function CopyRow({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const id = `${label.replace(/\s+/g, "-").toLowerCase()}-value`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setState("copied");
    } catch {
      setState("failed");
    }
  };
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="font-medium">
        {label}
      </label>
      <div className="flex gap-2">
        <input
          id={id}
          readOnly
          value={value}
          className={inputClass}
          onFocus={(e) => e.currentTarget.select()}
        />
        <button
          type="button"
          className={secondaryButton}
          onClick={() => void copy()}
        >
          {COPY.copy}
          <span className="sr-only"> {label}</span>
        </button>
      </div>
      {hint && (
        <p className="text-sm text-neutral-700 dark:text-neutral-300">{hint}</p>
      )}
      <p role="status" className="min-h-5 text-sm">
        {state === "copied"
          ? COPY.copied
          : state === "failed"
            ? COPY.copyFailed
            : ""}
      </p>
    </div>
  );
}

export function CreateDropForm({ sessionWallet }: { sessionWallet: string }) {
  const { connection } = useConnection();
  const { publicKey, signTransaction, sendTransaction } = useWallet();

  const [kind, setKind] = useState<DropKind>("WAITLIST");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [secret, setSecret] = useState("");
  const [price, setPrice] = useState("");
  const [supply, setSupply] = useState("100");
  const [quoting, setQuoting] = useState(false);
  const [image, setImage] = useState<File | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [phase, setPhase] = useState<Phase>("form");
  const [failure, setFailure] = useState<Failure | null>(null);
  const [announce, setAnnounce] = useState("");
  const [estimate, setEstimate] = useState<
    { rent: bigint; fee: bigint } | "error" | null
  >(null);
  const [result, setResult] = useState<{
    dropUrl: string;
    blinkUrl: string;
  } | null>(null);
  const [saved, setSaved] = useState(false);
  const created = useRef<CreatedDrop | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  // Estimate the Devnet cost before the person signs (R14.10).
  useEffect(() => {
    let cancelled = false;
    connection
      .getMinimumBalanceForRentExemption(DROP_ACCOUNT_SPACE)
      .then((rent) => {
        if (!cancelled)
          setEstimate({ rent: BigInt(rent), fee: BASE_FEE_LAMPORTS });
      })
      .catch(() => {
        if (!cancelled) setEstimate("error");
      });
    return () => {
      cancelled = true;
    };
  }, [connection]);

  const busy = phase !== "form" && phase !== "done";
  // Once the details are saved, they are locked so a retry cannot diverge from what is on the network.
  const locked = busy || saved;
  const walletMatches = publicKey?.toBase58() === sessionWallet;

  const fail = useCallback((f: Failure) => {
    setFailure(f);
    setPhase("form");
    setAnnounce(f.message);
  }, []);

  const focusFirstError = (errs: FieldErrors) => {
    const first = FIELD_ORDER.find((f) => errs[f]);
    if (first)
      requestAnimationFrame(() =>
        formRef.current
          ?.querySelector<HTMLElement>(`#create-${first}`)
          ?.focus(),
      );
  };

  const onTitle = (value: string) => {
    setTitle(value);
    if (!slugEdited) setSlug(slugFromTitle(value));
  };

  const run = useCallback(async () => {
    if (!publicKey || !walletMatches) return;
    setFailure(null);

    // Step 1: save the metadata as a PENDING drop. Skipped on retry.
    if (!created.current) {
      const local: FieldErrors = {};
      if (image) {
        if (!IMAGE_TYPES.includes(image.type))
          local.image = "Use a PNG, JPEG or WebP image.";
        else if (image.size > MAX_IMAGE_BYTES)
          local.image = "The image must be 1 MB or smaller.";
      }
      const supplyNumber = Number(supply);
      if (kind === "EVENT_PASS" && parseSolToLamports(price) === null) {
        local.basePriceSol = "Enter a price in SOL, for example 0.05.";
      }
      if (!/^\d+$/.test(supply.trim()))
        local.maxSupply = "Enter a whole number from 1 to 1,000,000.";
      if (Object.keys(local).length > 0) {
        setErrors(local);
        focusFirstError(local);
        return;
      }

      setPhase("creating");
      setAnnounce(COPY.steps.creating);
      const meta = {
        type: kind,
        title,
        description,
        slug,
        maxSupply: supplyNumber,
        ...(kind === "WAITLIST"
          ? { secret }
          : { basePriceSol: price.trim(), tokenQuotingEnabled: quoting }),
      };
      let res: Response;
      try {
        if (image) {
          const form = new FormData();
          form.set("meta", JSON.stringify(meta));
          form.set("image", image);
          res = await fetch("/api/drops", { method: "POST", body: form });
        } else {
          res = await fetch("/api/drops", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(meta),
          });
        }
      } catch {
        fail({ message: COPY.network });
        return;
      }
      const body = (await res
        .json()
        .catch(() => null)) as CreateResponseBody | null;
      if (!res.ok || !body?.id || !body.slug || !body.gatedContentHash) {
        if (body?.fields) {
          const mapped: FieldErrors = {};
          for (const [k, v] of Object.entries(body.fields)) {
            if (FIELD_ORDER.includes(k as FieldName))
              mapped[k as FieldName] = v;
          }
          setErrors(mapped);
          focusFirstError(mapped);
          fail({
            message: body.message ?? COPY.generic,
            requestId: body.requestId,
          });
          return;
        }
        if (res.status === 401) {
          fail({
            message:
              body?.message ?? "Sign in with your wallet to create a drop.",
            requestId: body?.requestId,
          });
          return;
        }
        fail({
          message: body?.message ?? COPY.generic,
          requestId: body?.requestId,
        });
        return;
      }
      setErrors({});

      // The hash that goes on chain is computed here and must equal what the server stored.
      const localHash = toHex(
        await sha256Bytes(kind === "WAITLIST" ? secret : ""),
      );
      if (localHash !== body.gatedContentHash) {
        fail({ message: COPY.hashMismatch, requestId: body.requestId });
        return;
      }
      created.current = { id: body.id, slug: body.slug };
      setSaved(true);
    }

    const drop = created.current;
    if (!drop) return;

    // Step 2: one create_drop signature, sent through our RPC proxy.
    if (!drop.signature) {
      if (!signTransaction) {
        fail({ message: COPY.noSigning });
        return;
      }
      setPhase("signing");
      setAnnounce(COPY.steps.signing);
      try {
        const hash = await sha256Bytes(kind === "WAITLIST" ? secret : "");
        const supplyNumber = Number(supply);
        const lamports =
          kind === "EVENT_PASS" ? (parseSolToLamports(price) ?? 0n) : 0n;
        const latest = await connection.getLatestBlockhash("confirmed");
        const tx = new Transaction({
          feePayer: new PublicKey(sessionWallet),
          blockhash: latest.blockhash,
          lastValidBlockHeight: latest.lastValidBlockHeight,
        }).add(
          buildCreateDropInstruction({
            creator: sessionWallet,
            slug: drop.slug,
            dropType: kind === "WAITLIST" ? 0 : 1,
            basePriceLamports: lamports,
            maxSupply: supplyNumber,
            gatedContentHash: hash,
          }),
        );
        drop.signature = await sendClaimTransaction(
          tx,
          { signTransaction, sendTransaction },
          connection,
        );
      } catch (err) {
        fail({
          message:
            err instanceof ClaimSendError
              ? `${err.message}${err.declined ? ` ${COPY.declinedKeep}` : ""}`
              : sendFailureCopy(err),
        });
        return;
      }
    }

    // Step 3: wait for the network, then ask the server to verify and publish.
    setPhase("confirming");
    setAnnounce(COPY.steps.confirming);
    if (!drop.onNetwork) {
      if (!(await waitForNetwork(connection, drop.signature))) {
        // The transaction failed or timed out. A fresh attempt needs a new signature.
        drop.signature = undefined;
        fail({ message: COPY.txFailed });
        return;
      }
      drop.onNetwork = true;
    }

    setPhase("publishing");
    setAnnounce(COPY.steps.publishing);
    let last: Failure = { message: COPY.generic };
    for (let i = 0; i < 5; i += 1) {
      let res: Response;
      try {
        res = await fetch(`/api/drops/${drop.id}/confirm`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ signature: drop.signature }),
        });
      } catch {
        last = { message: COPY.network };
        break;
      }
      const body = (await res
        .json()
        .catch(() => null)) as CreateResponseBody | null;
      if (res.ok && body) {
        const origin = window.location.origin;
        const dropUrl = `${origin}/drop/${drop.slug}`;
        const actionUrl = `${origin}/api/actions/drop/${drop.slug}`;
        setResult({
          dropUrl,
          blinkUrl: `https://dial.to/devnet?action=solana-action:${encodeURIComponent(actionUrl)}`,
        });
        setPhase("done");
        setAnnounce(COPY.doneHeading);
        return;
      }
      last = {
        message: body?.message ?? COPY.generic,
        requestId: body?.requestId,
      };
      if (body?.code !== "not_on_chain") break;
      await new Promise((r) => setTimeout(r, 2000));
    }
    fail(last);
  }, [
    publicKey,
    walletMatches,
    image,
    supply,
    kind,
    price,
    quoting,
    title,
    description,
    slug,
    secret,
    sessionWallet,
    connection,
    signTransaction,
    sendTransaction,
    fail,
  ]);

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!busy) void run();
  };

  if (phase === "done" && result) {
    return (
      <section
        aria-labelledby="created-heading"
        className="flex flex-col gap-4"
      >
        <p role="status" className="sr-only">
          {announce}
        </p>
        <h2 id="created-heading" className="text-2xl font-semibold">
          {COPY.doneHeading}
        </h2>
        <CopyRow label={COPY.dropUrl} value={result.dropUrl} />
        <CopyRow
          label={COPY.blinkUrl}
          value={result.blinkUrl}
          hint={COPY.blinkHint}
        />
      </section>
    );
  }

  const stepText =
    phase === "form" || phase === "done" ? "" : COPY.steps[phase];
  const retrying = saved;

  return (
    <form
      ref={formRef}
      onSubmit={onSubmit}
      noValidate
      className="flex flex-col gap-6"
    >
      <p role="status" aria-live="polite" className="sr-only">
        {announce}
      </p>

      <fieldset disabled={locked} className="flex flex-col gap-3">
        <legend className="mb-1 font-medium">{COPY.typeLegend}</legend>
        {(
          [
            ["WAITLIST", COPY.waitlist, COPY.waitlistHint],
            ["EVENT_PASS", COPY.eventPass, COPY.eventHint],
          ] as const
        ).map(([value, label, hint], i) => (
          <label key={value} className="flex min-h-11 items-start gap-3">
            <input
              id={i === 0 ? "create-type" : undefined}
              type="radio"
              name="type"
              value={value}
              checked={kind === value}
              onChange={() => setKind(value)}
              className="mt-1 h-5 w-5"
            />
            <span>
              <span className="block font-medium">{label}</span>
              <span className="block text-sm text-neutral-700 dark:text-neutral-300">
                {hint}
              </span>
            </span>
          </label>
        ))}
      </fieldset>

      <fieldset disabled={locked} className="flex flex-col gap-4">
        <legend className="sr-only">Drop details</legend>
        <Field id="create-title" label={COPY.title} error={errors.title}>
          {(d, invalid) => (
            <input
              id="create-title"
              className={inputClass}
              value={title}
              onChange={(e) => onTitle(e.target.value)}
              aria-invalid={invalid}
              aria-describedby={d || undefined}
              autoComplete="off"
            />
          )}
        </Field>
        <Field
          id="create-description"
          label={COPY.description}
          error={errors.description}
        >
          {(d, invalid) => (
            <textarea
              id="create-description"
              className={inputClass}
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              aria-invalid={invalid}
              aria-describedby={d || undefined}
            />
          )}
        </Field>
        <Field
          id="create-slug"
          label={COPY.slug}
          hint={COPY.slugHint}
          error={errors.slug}
        >
          {(d, invalid) => (
            <input
              id="create-slug"
              className={inputClass}
              value={slug}
              onChange={(e) => {
                setSlugEdited(true);
                setSlug(e.target.value);
              }}
              aria-invalid={invalid}
              aria-describedby={d || undefined}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
            />
          )}
        </Field>
        <Field
          id="create-image"
          label={COPY.image}
          hint={COPY.imageHint}
          error={errors.image}
        >
          {(d, invalid) => (
            <input
              id="create-image"
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className={inputClass}
              onChange={(e) => setImage(e.target.files?.[0] ?? null)}
              aria-invalid={invalid}
              aria-describedby={d || undefined}
            />
          )}
        </Field>
        {kind === "WAITLIST" ? (
          <Field
            id="create-secret"
            label={COPY.secret}
            hint={COPY.secretHint}
            error={errors.secret}
          >
            {(d, invalid) => (
              <textarea
                id="create-secret"
                className={inputClass}
                rows={3}
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
                aria-invalid={invalid}
                aria-describedby={d || undefined}
                autoComplete="off"
              />
            )}
          </Field>
        ) : (
          <Field
            id="create-basePriceSol"
            label={COPY.price}
            hint={COPY.priceHint}
            error={errors.basePriceSol}
          >
            {(d, invalid) => (
              <input
                id="create-basePriceSol"
                className={inputClass}
                inputMode="decimal"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                aria-invalid={invalid}
                aria-describedby={d || undefined}
                autoComplete="off"
              />
            )}
          </Field>
        )}
        {kind === "EVENT_PASS" && (
          <label className="flex min-h-11 items-start gap-3">
            <input
              id="create-tokenQuotingEnabled"
              type="checkbox"
              checked={quoting}
              onChange={(e) => setQuoting(e.target.checked)}
              aria-describedby="create-tokenQuotingEnabled-hint"
              className="mt-1 h-5 w-5"
            />
            <span>
              <span className="block font-medium">{COPY.quoting}</span>
              <span
                id="create-tokenQuotingEnabled-hint"
                className="block text-sm text-neutral-700 dark:text-neutral-300"
              >
                {COPY.quotingHint}
              </span>
            </span>
          </label>
        )}
        <Field
          id="create-maxSupply"
          label={COPY.supply}
          hint={COPY.supplyHint}
          error={errors.maxSupply}
        >
          {(d, invalid) => (
            <input
              id="create-maxSupply"
              className={inputClass}
              inputMode="numeric"
              value={supply}
              onChange={(e) => setSupply(e.target.value)}
              aria-invalid={invalid}
              aria-describedby={d || undefined}
              autoComplete="off"
            />
          )}
        </Field>
      </fieldset>

      <section
        aria-labelledby="estimate-heading"
        className="flex flex-col gap-1 rounded-lg border border-neutral-500 p-4"
      >
        <h2 id="estimate-heading" className="font-semibold">
          {COPY.estimateHeading}
        </h2>
        {estimate === null && <p className="text-sm">{COPY.estimateLoading}</p>}
        {estimate === "error" && <p className="text-sm">{COPY.estimateFail}</p>}
        {estimate && estimate !== "error" && (
          <p className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">
              About {formatSol(estimate.rent + estimate.fee)} SOL
            </span>
            <span className="inline-flex min-h-6 items-center rounded-full border border-neutral-700 px-2 text-xs font-semibold">
              {COPY.badge}
            </span>
          </p>
        )}
        <p className="text-sm text-neutral-700 dark:text-neutral-300">
          {COPY.estimateNote}
        </p>
      </section>

      <div className="flex flex-col gap-3">
        <WalletButton />
        {!publicKey && <p className="text-sm">{COPY.connect}</p>}
        {publicKey && !walletMatches && (
          <p role="alert" className="text-sm font-medium">
            {COPY.wrongWallet}
          </p>
        )}
        <button
          type="submit"
          className={primaryButton}
          disabled={busy || !publicKey || !walletMatches}
        >
          {retrying && failure ? COPY.tryAgain : COPY.submit}
        </button>
        {stepText && (
          <p className="flex items-center gap-2 text-sm">
            <span
              aria-hidden
              className="h-3 w-3 rounded-full bg-current motion-safe:animate-pulse"
            />
            {stepText}
          </p>
        )}
        {failure && (
          <div role="alert" className="flex flex-col gap-1">
            <p className="font-medium text-red-700 dark:text-red-400">
              {failure.message}
            </p>
            {failure.requestId && (
              <p className="text-xs">Request id: {failure.requestId}</p>
            )}
          </div>
        )}
      </div>
    </form>
  );
}
